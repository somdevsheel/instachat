const analytics = require('../services/analytics.service');
const postService = require('../services/post.service');
const notificationService = require('../services/notification.service');
const catchAsync = require('../utils/catchAsync');
const { parseLimit, decodeCursor, encodeCursor } = require('../utils/cursor');
const extractHashtags = require('../utils/extractHashtags');
const extractMentions = require('../utils/extractMentions');
const User = require('../models/user.model');
const Post = require('../models/Post');
const Reel = require('../models/Reel');
const Comment = require('../models/Comment');
const mongoose = require('mongoose');
const access = require('../services/access.service');
const engagement = require('../services/engagement.service');
const { assertRepostable } = access;
const { verifyUploadedMedia } = require('../utils/verifyUpload');
const logger = require('../utils/logger');
const str = require('../utils/str');
const moderation = require('../services/moderation.service');
const { derivedKeys } = require('../utils/s3Media');

/**
 * ======================================================
 * CDN BASE URL
 * Prefer CloudFront, fallback to S3 public URL
 * ======================================================
 */
const CDN_BASE_URL =
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

// URLs of the resized copies the media Lambdas write next to an upload
// (utils/s3Media derivedKeys). Only when IMAGE_VARIANTS=on, i.e. the
// imageProcessor Lambda is deployed; they appear a few seconds after upload,
// so clients fall back to the original while they are missing.
const variantUrls = (key, type) => {
  if (process.env.IMAGE_VARIANTS !== 'on') return {};
  const keys = derivedKeys(key);
  if (type === 'image' && keys.length === 2) {
    return { thumbnail: `${CDN_BASE_URL}/${keys[0]}`, medium: `${CDN_BASE_URL}/${keys[1]}` };
  }
  if (type === 'video' && keys.length === 1) return { thumbnail: `${CDN_BASE_URL}/${keys[0]}` };
  return {};
};

/**
 * ======================================================
 * CREATE POST
 * POST /api/v1/feed/posts
 * ======================================================
 */
exports.createPost = catchAsync(async (req, res) => {
  const { caption, media, location } = req.body;
  const userId = req.user.id;

  const trimmedCaption = str(caption) || '';

  if (!media && !trimmedCaption) {
    return res.status(400).json({
      success: false,
      message: 'Post needs either media or text',
    });
  }

  let mediaWithUrls;
  if (media) {
    if (!media.type || !media.originalKey) {
      return res.status(400).json({
        success: false,
        message: 'Media is required with type and originalKey',
      });
    }

    if (!['image', 'video'].includes(media.type)) {
      return res.status(400).json({
        success: false,
        message: 'Media type must be image or video',
      });
    }

    await verifyUploadedMedia(media.originalKey, userId, media.type);

    mediaWithUrls = {
      type: media.type,
      originalKey: media.originalKey,
      variants: {
        original: `${CDN_BASE_URL}/${media.originalKey}`,
        ...variantUrls(media.originalKey, media.type),
      },
    };
  }

  const post = await postService.createPost({
    user: userId,
    caption: trimmedCaption,
    media: mediaWithUrls,
    location: str(location) || '',
    hashtags: extractHashtags(trimmedCaption),
  });

  // Image scan (MODERATION_SCAN), after the response; never fails the upload.
  setImmediate(() => moderation.scanNewContent('post', post));
  analytics.track('post_created', userId, { props: { mediaType: media?.type || 'text' } });

  await post.populate('user', 'username profilePicture');

  res.status(201).json({
    success: true,
    data: post,
  });
});

/**
 * ======================================================
 * HOME FEED (ALL USERS)
 * GET /api/v1/feed
 * ======================================================
 */
exports.getFeed = catchAsync(async (req, res) => {
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(parseInt(req.query.limit) || 10, 50);
  const currentUserId = req.user?.id || null;

  // 🚫 Disable caching (feeds must always be fresh)
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  const filter = ['following', 'close_friends'].includes(req.query.filter)
    ? req.query.filter
    : 'for_you';

  const before = typeof req.query.before === 'string' ? req.query.before : null;
  // App builds from before cursors send ?page=N; they get the plain
  // newest-first feed (a ranked feed can't be paged by offset).
  const legacyPaging = !before && req.query.page !== undefined;

  const { posts, nextCursor, hasMore } = await postService.queryPosts({
    limit,
    page,
    before,
    currentUserId,
    filter,
    legacyPaging,
  });

  res.status(200).json({
    success: true,
    page,
    limit,
    results: posts.length,
    nextCursor,
    hasMore,
    data: posts,
  });
});

/**
 * ======================================================
 * GET SINGLE POST
 * GET /api/v1/feed/posts/:postId
 * ======================================================
 */
exports.getPostById = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const currentUserId = req.user?.id || null;

  await access.loadViewable(Post, postId, currentUserId);

  const post = await postService.getPostById(postId, currentUserId);

  if (!post) {
    return res.status(404).json({
      success: false,
      message: 'Post not found',
    });
  }

  res.status(200).json({
    success: true,
    data: post,
  });
});

/**
 * ======================================================
 * LIKE / UNLIKE POST
 * PUT /api/v1/feed/posts/:postId/like
 * ======================================================
 */
exports.likePost = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const userId = req.user.id;

  const target = await access.loadViewable(Post, postId, userId);

  const result = await postService.toggleLike(postId, userId);

  // 🔔 CREATE NOTIFICATION (only when liking, not unliking)
  if (result.liked) {
    try {
      const post = await postService.getPostById(postId);
      
      await notificationService.createNotification({
        recipient: post.user._id,
        sender: userId,
        type: 'like',
        post: postId,
        message: 'liked your post',
      });
    } catch (notifErr) {
      logger.error('Failed to create like notification:', notifErr);
      // Don't fail the like action if notification fails
    }
  }

  // 🔔 Real-time update (private accounts: owner only)
  access.emitForOwner(req.app.get('io'), target.user, 'post_like_updated', {
    postId,
    userId,
    liked: result.liked,
    likesCount: result.likesCount,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

/**
 * ======================================================
 * PROFILE POSTS (ONLY ONE USER)
 * GET /api/v1/feed/posts/user/:userId
 * ======================================================
 */
exports.getUserPosts = catchAsync(async (req, res) => {
  const { userId } = req.params;
  const currentUserId = req.user?.id || null;

  const owner = mongoose.isValidObjectId(userId)
    ? await User.findById(userId).select('isPrivate').lean()
    : null;
  if (!owner) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  await access.assertCanView(currentUserId, owner);

  // Paged when the client asks (?limit= and/or ?before=<cursor>).
  const paged = req.query.limit !== undefined || req.query.before !== undefined;
  if (!paged) {
    const posts = await postService.getUserPosts(userId, currentUserId);
    return res.status(200).json({ success: true, results: posts.length, data: posts });
  }

  const limit = parseLimit(req.query.limit, { def: 24, max: 50 });
  const before = decodeCursor(req.query.before);
  const posts = await postService.getUserPosts(userId, currentUserId, { before, limit: limit + 1 });
  const hasMore = posts.length > limit;
  if (hasMore) posts.length = limit;
  res.status(200).json({
    success: true,
    results: posts.length,
    data: posts,
    nextCursor: hasMore ? encodeCursor(posts[posts.length - 1]) : null,
  });
});

/**
 * ======================================================
 * ADD COMMENT
 * POST /api/v1/feed/posts/:postId/comments
 * ======================================================
 */
exports.addComment = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const { text, replyTo } = req.body;
  const userId = req.user.id;

  if (!text || !text.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Comment text is required',
    });
  }

  await access.loadViewable(Post, postId, userId);

  // Resolve @mentions in the text to real users (silently drops any
  // that don't match a real username — no error for a typo'd mention).
  const mentionedUsernames = extractMentions(text);
  const mentionedUsers = mentionedUsernames.length
    ? await User.find({ username: { $in: mentionedUsernames } }).select('_id')
    : [];

  const result = await postService.addComment(postId, {
    user: userId,
    content: text.trim(),
    replyTo: replyTo || null,
    mentions: mentionedUsers.map((u) => u._id),
  });
  if (result) {
    analytics.track('comment_created', userId, { owner: result.postOwnerId, props: { on: 'post', reply: Boolean(replyTo) } });
  }

  if (!result) {
    return res.status(404).json({
      success: false,
      message: 'Post not found',
    });
  }

  const { comment, postOwnerId, parentAuthorId } = result;

  // 🔔 NOTIFY — the parent comment's author for a reply, otherwise the
  // post owner. createNotification already no-ops on self-notifying.
  try {
    if (replyTo && parentAuthorId) {
      await notificationService.createNotification({
        recipient: parentAuthorId,
        sender: userId,
        type: 'comment',
        post: postId,
        message: 'replied to your comment',
      });
    } else if (postOwnerId) {
      await notificationService.createNotification({
        recipient: postOwnerId,
        sender: userId,
        type: 'comment',
        post: postId,
        message: 'commented on your post',
      });
    }
  } catch (notifErr) {
    logger.error('Failed to create comment notification:', notifErr);
    // Don't fail the comment action if notification fails
  }

  // 🔔 NOTIFY mentioned users
  try {
    await Promise.all(
      mentionedUsers.map((user) =>
        notificationService.createNotification({
          recipient: user._id,
          sender: userId,
          type: 'mention',
          post: postId,
          message: 'mentioned you in a comment',
        })
      )
    );
  } catch (notifErr) {
    logger.error('Failed to create mention notification:', notifErr);
  }

  res.status(201).json({
    success: true,
    data: comment,
  });
});

/**
 * ======================================================
 * GET COMMENTS (top-level only, with reply counts)
 * GET /api/v1/feed/posts/:postId/comments
 * ======================================================
 */
exports.getComments = catchAsync(async (req, res) => {
  const { postId } = req.params;

  await access.loadViewable(Post, postId, req.user.id);

  const comments = await postService.getComments(postId, req.user.id);

  res.status(200).json({
    success: true,
    results: comments.length,
    data: comments,
  });
});

/**
 * ======================================================
 * GET REPLIES TO A COMMENT
 * GET /api/v1/feed/comments/:commentId/replies
 * ======================================================
 */
exports.getCommentReplies = catchAsync(async (req, res) => {
  const { commentId } = req.params;

  await access.loadViewable(Comment, commentId, req.user.id);

  const replies = await postService.getCommentReplies(commentId, req.user.id);

  res.status(200).json({
    success: true,
    results: replies.length,
    data: replies,
  });
});

/**
 * ======================================================
 * TOGGLE COMMENT LIKE
 * PUT /api/v1/feed/comments/:commentId/like
 * ======================================================
 */
exports.toggleCommentLike = catchAsync(async (req, res) => {
  const { commentId } = req.params;
  const userId = req.user.id;

  await access.loadViewable(Comment, commentId, userId);

  const result = await postService.toggleCommentLike(commentId, userId);

  if (!result) {
    return res.status(404).json({
      success: false,
      message: 'Comment not found',
    });
  }

  if (
    result.liked &&
    result.commentUserId &&
    result.commentUserId.toString() !== userId.toString()
  ) {
    try {
      await notificationService.createNotification({
        recipient: result.commentUserId,
        sender: userId,
        type: 'like',
        message: 'liked your comment',
      });
    } catch (notifErr) {
      logger.error('Failed to create comment-like notification:', notifErr);
    }
  }

  res.status(200).json({
    success: true,
    data: { liked: result.liked, likesCount: result.likesCount },
  });
});

/**
 * ======================================================
 * REPOST A POST
 * POST /api/v1/feed/posts/:postId/repost
 * ======================================================
 */
exports.repostPost = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const { caption } = req.body;
  const userId = req.user.id;

  await access.loadViewable(Post, postId, userId);
  await assertRepostable(Post, postId, userId);

  const result = await postService.repostContent(postId, 'post', userId, caption);

  if (!result) {
    return res.status(404).json({
      success: false,
      message: 'Post not found',
    });
  }

  const { repost, originalOwnerId } = result;

  if (originalOwnerId && originalOwnerId.toString() !== userId.toString()) {
    try {
      await notificationService.createNotification({
        recipient: originalOwnerId,
        sender: userId,
        type: 'repost',
        post: repost.repostOf,
        message: 'reposted your post',
      });
    } catch (notifErr) {
      logger.error('Failed to create repost notification:', notifErr);
    }
  }

  res.status(201).json({
    success: true,
    data: repost,
  });
});

/**
 * ======================================================
 * DELETE POST
 * DELETE /api/v1/feed/posts/:postId
 * ======================================================
 */
/**
 * ======================================================
 * EDIT POST CAPTION
 * PATCH /api/v1/feed/posts/:postId  { caption }
 * ======================================================
 * Owner only. Hashtags are re-read from the new caption. A post with no
 * media and no repost needs some text.
 */
exports.updatePost = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const { caption } = req.body || {};

  if (typeof caption !== 'string') {
    return res.status(400).json({ success: false, message: 'caption is required' });
  }
  const trimmed = caption.trim();
  if (trimmed.length > 2200) {
    return res.status(400).json({ success: false, message: 'Caption cannot exceed 2200 characters' });
  }
  if (!mongoose.isValidObjectId(postId)) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  const post = await Post.findById(postId).select('user media repostOf');
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }
  if (post.user.toString() !== req.user.id) {
    return res.status(403).json({ success: false, message: 'Not authorized to edit this post' });
  }
  if (!trimmed && !post.media && !post.repostOf) {
    return res.status(400).json({ success: false, message: 'A text post needs some text' });
  }

  await Post.updateOne(
    { _id: postId },
    { $set: { caption: trimmed, hashtags: extractHashtags(trimmed), editedAt: new Date() } }
  );
  const updated = await postService.getPostById(postId, req.user.id);
  res.status(200).json({ success: true, data: updated });
});

/**
 * ======================================================
 * DELETE COMMENT
 * DELETE /api/v1/feed/comments/:commentId
 * ======================================================
 * The comment's author, or the owner of the post/reel it's on. Replies to
 * it go too, and the post's/reel's commentsCount drops by all of them.
 */
exports.deleteComment = catchAsync(async (req, res) => {
  const { commentId } = req.params;
  const userId = req.user.id;
  if (!mongoose.isValidObjectId(commentId)) {
    return res.status(404).json({ success: false, message: 'Comment not found' });
  }

  const comment = await Comment.findById(commentId).select('user post reel').lean();
  if (!comment) {
    return res.status(404).json({ success: false, message: 'Comment not found' });
  }

  const Model = comment.post ? Post : Reel;
  const targetId = comment.post || comment.reel;
  const target = await Model.findById(targetId).select('user').lean();
  const isAuthor = comment.user.toString() === userId;
  const isContentOwner = target && target.user.toString() === userId;
  if (!isAuthor && !isContentOwner) {
    return res.status(403).json({ success: false, message: 'Not authorized to delete this comment' });
  }

  const { deletedCount } = await Comment.deleteMany({
    $or: [{ _id: commentId }, { replyTo: commentId }],
  });
  if (deletedCount) {
    await Model.updateOne({ _id: targetId }, [
      { $set: { commentsCount: { $max: [0, { $subtract: ['$commentsCount', deletedCount] }] } } },
    ]);
  }

  res.status(200).json({ success: true, data: { commentId, deleted: deletedCount } });
});

exports.deletePost = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const userId = req.user.id;

  const post = await postService.getPostById(postId);

  if (!post) {
    return res.status(404).json({
      success: false,
      message: 'Post not found',
    });
  }

  if (post.user._id.toString() !== userId) {
    return res.status(403).json({
      success: false,
      message: 'Not authorized to delete this post',
    });
  }

  await postService.deletePostById(postId);

  res.status(200).json({
    success: true,
    message: 'Post deleted successfully',
  });
});

/**
 * ======================================================
 * EXPLORE
 * GET /api/v1/feed/explore?before=&limit=
 * ======================================================
 * Ranked posts with media from accounts the viewer doesn't follow
 * (services/ranking.service.js). Page with nextCursor as `before`.
 */
exports.getExplore = catchAsync(async (req, res) => {
  const limit = parseLimit(req.query.limit, { def: 30, max: 60 });
  const before = typeof req.query.before === 'string' ? req.query.before : null;

  res.set('Cache-Control', 'no-store, private');
  const { posts, nextCursor, hasMore } = await postService.queryExplore({
    limit,
    before,
    currentUserId: req.user.id,
  });

  res.status(200).json({ success: true, data: posts, nextCursor, hasMore });
});

/**
 * ======================================================
 * HASHTAG PAGE
 * GET /api/v1/feed/tags/:tag?before=&limit=
 * ======================================================
 */
exports.getTagPosts = catchAsync(async (req, res) => {
  const tag = postService.normalizeTag(req.params.tag);
  if (!tag) {
    return res.status(400).json({ success: false, message: 'Invalid hashtag' });
  }
  const result = await postService.queryTagPosts({
    tag,
    limit: parseLimit(req.query.limit, { def: 30, max: 60 }),
    before: typeof req.query.before === 'string' ? req.query.before : null,
    currentUserId: req.user.id,
  });
  res.status(200).json({
    success: true,
    tag,
    data: result.posts,
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
    ...(result.postsCount !== undefined ? { postsCount: result.postsCount } : {}),
  });
});

/**
 * ======================================================
 * TRENDING HASHTAGS
 * GET /api/v1/feed/trending
 * ======================================================
 */
exports.getTrending = catchAsync(async (req, res) => {
  const tags = await postService.getTrendingHashtags(parseLimit(req.query.limit, { def: 5, max: 20 }));

  res.status(200).json({
    success: true,
    data: tags,
  });
});

/**
 * ======================================================
 * TOGGLE SAVE POST
 * PUT /api/v1/feed/posts/:postId/save
 * ======================================================
 */
exports.toggleSavePost = catchAsync(async (req, res) => {
  const { postId } = req.params;
  const userId = req.user.id;

  await access.loadViewable(Post, postId, userId);

  const post = await Post.exists({ _id: postId });
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  const { saved } = await engagement.toggleSave('Post', postId, userId);

  res.status(200).json({
    success: true,
    data: { saved },
  });
});

/**
 * ======================================================
 * INCREMENT SHARE COUNT
 * PUT /api/v1/feed/posts/:postId/share
 * ======================================================
 */
exports.sharePost = catchAsync(async (req, res) => {
  const { postId } = req.params;

  await access.loadViewable(Post, postId, req.user.id);

  const post = await Post.findByIdAndUpdate(
    postId,
    { $inc: { shareCount: 1 } },
    { new: true }
  ).select('shareCount');

  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  res.status(200).json({
    success: true,
    data: { shareCount: post.shareCount },
  });
});

/**
 * ======================================================
 * GET SAVED POSTS
 * GET /api/v1/feed/saved
 * ======================================================
 */
exports.getSavedPosts = catchAsync(async (req, res) => {
  const ids = await engagement.savedIds(req.user.id, 'Post');

  // Saved posts from accounts that later went private / blocked me
  // drop out of the list.
  const hidden = await access.getHiddenAuthorIds(req.user.id);
  const found = await Post.find({ _id: { $in: ids }, user: { $nin: hidden } })
    .select(postService.HIDDEN_FIELDS)
    .populate('user', 'username name profilePicture')
    .populate(postService.REPOST_POPULATE)
    .lean();
  // Most recently saved first.
  const byId = new Map(found.map((p) => [p._id.toString(), p]));
  const posts = access.redactHiddenReposts(
    ids.map((id) => byId.get(id.toString())).filter(Boolean),
    hidden
  );
  const flagged = (await postService.withLikeFlags(posts, req.user.id)).map((p) => ({
    ...p,
    isSaved: true,
  }));

  res.status(200).json({
    success: true,
    results: flagged.length,
    data: flagged,
  });
});