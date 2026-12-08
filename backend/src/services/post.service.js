const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Reel = require('../models/Reel');
const graph = require('./graph.service');
const access = require('./access.service');
const engagement = require('./engagement.service');
const str = require('../utils/str');
const { encodeCursor, decodeCursor, olderThan } = require('../utils/cursor');

// Likes and comments live in their own collections now. Older documents
// may still carry the embedded `likes` / `comments` arrays until the
// migration scripts drop them; never send those (they leak who liked
// what). Clients get `likesCount` / `commentsCount` + a per-viewer `isLiked`.
const HIDDEN_FIELDS = '-likes -comments';

const REPOST_POPULATE = {
  path: 'repostOf',
  select: HIDDEN_FIELDS,
  populate: { path: 'user', select: 'username name profilePicture' },
};

const withLikeFlags = async (posts, currentUserId) => {
  const liked = await engagement.likedIdSet(posts.map((p) => p._id), currentUserId);
  return posts.map((post) => ({ ...post, isLiked: liked.has(post._id.toString()) }));
};

/**
 * ======================================================
 * CREATE POST
 * ======================================================
 */
const createPost = async (postBody) => {
  return await Post.create(postBody);
};

/**
 * ======================================================
 * QUERY FEED POSTS
 * Returns { posts, nextCursor, hasMore }.
 * Pass `before` (a nextCursor) to page; `page` is the legacy
 * offset form, kept for app builds that predate cursors.
 * ======================================================
 */
const queryPosts = async ({
  limit = 10,
  page = 1,
  before = null,
  currentUserId = null,
  filter = 'for_you',
} = {}) => {
  const query = {};
  if (filter === 'following' && currentUserId) {
    query.user = { $in: [...(await graph.getFollowingIds(currentUserId)), currentUserId] };
  } else if (filter === 'close_friends' && currentUserId) {
    query.user = { $in: [...(await graph.getCloseFriendIds(currentUserId)), currentUserId] };
  }

  // Leave out blocked users, private accounts I don't follow, and
  // people I've muted. (Reposts of hidden-but-not-muted authors are
  // redacted below; muted authors' content is simply skipped.)
  const hidden = currentUserId ? await access.getHiddenAuthorIds(currentUserId) : [];
  const excluded = currentUserId ? await access.getFeedExcludedAuthorIds(currentUserId) : [];
  if (excluded.length) query.user = { ...(query.user || {}), $nin: excluded };

  const cursor = decodeCursor(before);
  if (cursor) Object.assign(query, olderThan(cursor));

  // One extra row tells us whether another page exists.
  let q = Post.find(query)
    .select(HIDDEN_FIELDS)
    .populate('user', 'username name profilePicture')
    .populate(REPOST_POPULATE)
    .sort({ createdAt: -1, _id: -1 });
  if (!cursor) q = q.skip((page - 1) * limit);
  const rows = await q.limit(limit + 1).lean();

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? encodeCursor(pageRows[pageRows.length - 1]) : null;

  let posts = access.redactHiddenReposts(pageRows, hidden);

  if (currentUserId) {
    const savedSet = await engagement.savedIdSet(posts.map((p) => p._id), currentUserId);
    posts = (await withLikeFlags(posts, currentUserId)).map((post) => ({
      ...post,
      isSaved: savedSet.has(post._id.toString()),
    }));
  }

  return { posts, nextCursor, hasMore };
};

/**
 * ======================================================
 * GET POST BY ID
 * ======================================================
 */
const getPostById = async (postId, currentUserId = null) => {
  const post = await Post.findById(postId)
    .select(HIDDEN_FIELDS)
    .populate('user', 'username name profilePicture')
    .populate(REPOST_POPULATE)
    .lean();

  if (!post) return null;

  if (!currentUserId) return { ...post, isLiked: false };

  const [visible] = access.redactHiddenReposts(
    [post],
    await access.getHiddenAuthorIds(currentUserId)
  );
  const [flagged] = await withLikeFlags([visible], currentUserId);
  return flagged;
};

/**
 * ======================================================
 * DELETE POST
 * ======================================================
 */
const deletePostById = async (postId) => {
  const post = await Post.findById(postId);
  if (!post) {
    throw new Error('Post not found');
  }

  // Media in S3 (+ variants), comments, reposts, saves, notifications.
  await require('./contentDeletion.service').deletePost(postId);
  return post;
};

/**
 * ======================================================
 * TOGGLE LIKE
 * ======================================================
 */
const toggleLike = async (postId, userId) => {
  const result = await engagement.toggleLike(Post, postId, userId);
  if (!result) throw new Error('Post not found');
  return { postId, userId, ...result };
};

/**
 * ======================================================
 * REPOST (a Post or a Reel)
 * Reposts are represented as a new Post document with
 * repostOf/repostOfModel pointing at the original content,
 * so they surface in feeds/profiles like any other post.
 * Reposting a repost re-targets onto the original content
 * instead of nesting repost-of-a-repost chains.
 * ======================================================
 */
const repostContent = async (contentId, contentType, userId, caption = '') => {
  const SourceModel = contentType === 'reel' ? Reel : Post;
  const source = await SourceModel.findById(contentId).select('repostOf repostOfModel');
  if (!source) return null;

  const targetId = source.repostOf || source._id;
  const targetModel = source.repostOfModel || (contentType === 'reel' ? 'Reel' : 'Post');
  const TargetModel = targetModel === 'Reel' ? Reel : Post;

  const original = await TargetModel.findById(targetId).select('user');
  if (!original) return null;

  const repost = await Post.create({
    user: userId,
    caption: str(caption) || '',
    repostOf: targetId,
    repostOfModel: targetModel,
  });

  await TargetModel.findByIdAndUpdate(targetId, { $inc: { shareCount: 1 } });
  await repost.populate('user', 'username name profilePicture');
  await repost.populate(REPOST_POPULATE);

  return { repost, originalOwnerId: original.user };
};

/**
 * ======================================================
 * GET USER POSTS
 * ======================================================
 */
const getUserPosts = async (userId, currentUserId = null) => {
  let posts = await Post.find({ user: userId })
    .select(HIDDEN_FIELDS)
    .populate('user', 'username name profilePicture')
    .populate(REPOST_POPULATE)
    .sort({ createdAt: -1 })
    .lean();

  if (!currentUserId) return posts;

  posts = access.redactHiddenReposts(posts, await access.getHiddenAuthorIds(currentUserId));

  return withLikeFlags(posts, currentUserId);
};

/**
 * ======================================================
 * ADD COMMENT (or reply, if commentData.replyTo is set)
 * ======================================================
 */
const addComment = async (postId, commentData) => {
  const post = await Post.findById(postId).select('user');
  if (!post) return null;

  let parentAuthorId = null;
  let replyTo = commentData.replyTo || null;

  if (replyTo) {
    const parent = await Comment.findById(replyTo).select('user replyTo');
    if (!parent) {
      replyTo = null;
    } else {
      parentAuthorId = parent.user;
      // Replies stay one level deep in storage: replying to a reply
      // re-parents onto that reply's thread root, so the whole thread
      // still surfaces as one flat "View replies" list.
      if (parent.replyTo) {
        replyTo = parent.replyTo;
      }
    }
  }

  const comment = await Comment.create({
    post: postId,
    user: commentData.user,
    content: commentData.content,
    replyTo,
    mentions: commentData.mentions || [],
  });

  await Post.findByIdAndUpdate(postId, { $inc: { commentsCount: 1 } });
  await comment.populate('user', 'username name profilePicture');
  await comment.populate('mentions', 'username');

  return { comment, postOwnerId: post.user, parentAuthorId };
};

/**
 * ======================================================
 * GET TOP-LEVEL COMMENTS (with reply counts)
 * ======================================================
 */
const getComments = async (postId, currentUserId = null) => {
  const comments = await Comment.find({ post: postId, replyTo: null })
    .sort({ createdAt: -1 })
    .populate('user', 'username name profilePicture')
    .populate('mentions', 'username')
    .lean();

  if (comments.length === 0) return [];

  const replyCounts = await Comment.aggregate([
    { $match: { replyTo: { $in: comments.map((c) => c._id) } } },
    { $group: { _id: '$replyTo', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(replyCounts.map((r) => [r._id.toString(), r.count]));

  return comments.map(({ likes, ...c }) => ({
    ...c,
    repliesCount: countMap.get(c._id.toString()) || 0,
    isLiked: currentUserId
      ? (likes || []).some((id) => id.toString() === currentUserId.toString())
      : false,
  }));
};

/**
 * ======================================================
 * GET REPLIES TO A COMMENT
 * ======================================================
 */
const getCommentReplies = async (commentId, currentUserId = null) => {
  const replies = await Comment.find({ replyTo: commentId })
    .sort({ createdAt: 1 })
    .populate('user', 'username name profilePicture')
    .populate('mentions', 'username')
    .lean();

  return replies.map(({ likes, ...r }) => ({
    ...r,
    isLiked: currentUserId
      ? (likes || []).some((id) => id.toString() === currentUserId.toString())
      : false,
  }));
};

/**
 * ======================================================
 * TOGGLE COMMENT LIKE
 * ======================================================
 */
const toggleCommentLike = async (commentId, userId) => {
  const comment = await Comment.findById(commentId);
  if (!comment) return null;

  const liked = comment.likes.some((id) => id.toString() === userId.toString());
  if (liked) {
    comment.likes.pull(userId);
  } else {
    comment.likes.push(userId);
  }
  comment.likesCount = comment.likes.length;
  await comment.save();

  return { liked: !liked, likesCount: comment.likesCount, commentUserId: comment.user };
};

/**
 * ======================================================
 * TRENDING HASHTAGS
 * Counts hashtag usage across recent posts.
 * ======================================================
 */
const getTrendingHashtags = async (limit = 5, sinceDays = 30) => {
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);

  return Post.aggregate([
    { $match: { createdAt: { $gte: since }, hashtags: { $exists: true, $ne: [] } } },
    { $unwind: '$hashtags' },
    { $group: { _id: '$hashtags', postsCount: { $sum: 1 } } },
    { $sort: { postsCount: -1 } },
    { $limit: limit },
    { $project: { _id: 0, tag: '$_id', postsCount: 1 } },
  ]);
};

module.exports = {
  HIDDEN_FIELDS,
  REPOST_POPULATE,
  withLikeFlags,
  createPost,
  queryPosts,
  getPostById,
  deletePostById,
  toggleLike,
  getUserPosts,
  addComment,
  getComments,
  getCommentReplies,
  toggleCommentLike,
  getTrendingHashtags,
  repostContent,
};
