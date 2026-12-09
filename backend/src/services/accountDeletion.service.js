const mongoose = require('mongoose');
const graph = require('./graph.service');
const {
  urlToKey,
  derivedKeys,
  collectMediaKeys,
  deleteS3Keys,
  deleteS3Prefixes,
  reelHlsPrefix,
} = require('../utils/s3Media');
const logger = require('../utils/logger');

const User = require('../models/user.model');
const Post = require('../models/Post');
const Reel = require('../models/Reel');
const Story = require('../models/Story');
const Comment = require('../models/Comment');
const Notification = require('../models/notification.model');
const Report = require('../models/report.model');
const Chat = require('../models/chat.model');
const Message = require('../models/message.model');
const Note = require('../models/Note');
const Listing = require('../models/Listing');
const Group = require('../models/Group');
const Event = require('../models/Event');
const GroupPost = require('../models/GroupPost');
const Otp = require('../models/Otp.model');
const Session = require('../models/session.model');
const MediaTranscode = require('../models/mediaTranscode.model');
const engagement = require('./engagement.service');
const { ensureAdmin } = require('./groupChat.service');

/**
 * ======================================================
 * ACCOUNT DELETION (full erasure)
 * ======================================================
 * Used by both "delete my account" and admin delete. Removes the user
 * and everything that is theirs or points at them:
 *
 * - their posts, reels, stories, comments, notes, listings, events and
 *   groups they created, notifications to/from them, reports by/about
 *   them, OTPs, social-graph rows (Postgres)
 * - every message they sent (+ attachments); 1-to-1 chats with them are
 *   deleted entirely; they're removed from group chats
 * - their likes, story views/reactions, reel comments, group/event
 *   memberships on OTHER people's content (counts kept consistent)
 * - other users' reposts / saves of their deleted content
 * - all their media in S3 (posts, reels, stories, chat attachments,
 *   listing images, avatar), deleted last and best-effort
 */

const deleteAccountData = async (userId) => {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const user = await User.findById(uid).select('email profilePicture').lean();
  if (!user) return null;

  /* ---------- gather what is being deleted ---------- */
  const [posts, reels, stories, listings, sentAttachments, chats, ownGroups, ownEvents, groupPosts] = await Promise.all([
    Post.find({ user: uid }).select('_id media').lean(),
    Reel.find({ user: uid }).select('_id videoKey thumbnailUrl').lean(),
    Story.find({ user: uid }).select('_id media').lean(),
    Listing.find({ seller: uid }).select('image images').lean(),
    Message.find({ sender: uid, 'attachment.originalKey': { $exists: true } })
      .select('attachment')
      .lean(),
    Chat.find({ participants: uid }).select('_id isGroup').lean(),
    Group.find({ creator: uid }).select('_id coverKey').lean(),
    Event.find({ host: uid }).select('coverKey').lean(),
    GroupPost.find({ author: uid }).select('image').lean(),
  ]);
  const ownGroupIds = ownGroups.map((g) => g._id);
  // Posts by anyone in the groups they created go with those groups.
  const postsInOwnGroups = ownGroupIds.length
    ? await GroupPost.find({ group: { $in: ownGroupIds }, author: { $ne: uid } }).select('image').lean()
    : [];

  const postIds = posts.map((p) => p._id);
  const reelIds = reels.map((r) => r._id);
  // Other people's reposts of their content are deleted along with it.
  const repostIds = await Post.find({ repostOf: { $in: [...postIds, ...reelIds] } }).distinct('_id');
  const storyIds = stories.map((s) => s._id);
  const directChatIds = chats.filter((c) => !c.isGroup).map((c) => c._id);
  const groupChatIds = chats.filter((c) => c.isGroup).map((c) => c._id);

  const s3Keys = [
    ...posts.flatMap((p) => collectMediaKeys(p.media)),
    ...reels.flatMap((r) => [r.videoKey, urlToKey(r.thumbnailUrl)]),
    ...stories.flatMap((s) => collectMediaKeys(s.media)),
    ...listings.flatMap((l) => [
      urlToKey(l.image),
      ...derivedKeys(urlToKey(l.image)),
      ...(l.images || []).map((p) => p.key),
    ]),
    ...ownGroups.map((g) => g.coverKey),
    ...ownEvents.map((e) => e.coverKey),
    ...[...groupPosts, ...postsInOwnGroups].map((p) => p.image?.key),
    ...sentAttachments.flatMap((m) => collectMediaKeys(m.attachment)),
    urlToKey(user.profilePicture),
    ...derivedKeys(urlToKey(user.profilePicture)),
  ];

  // Attachments in 1-to-1 chats from the OTHER person go too (the whole
  // conversation is removed).
  if (directChatIds.length) {
    const otherAttachments = await Message.find({
      chat: { $in: directChatIds },
      sender: { $ne: uid },
      'attachment.originalKey': { $exists: true },
    })
      .select('attachment')
      .lean();
    otherAttachments.forEach((m) => s3Keys.push(...collectMediaKeys(m.attachment)));
  }

  /* ---------- comments: keep counts on others' content right ---------- */
  const userComments = await Comment.find({ user: uid }).select('post reel').lean();
  const commentCounts = new Map();
  userComments.forEach((c) => {
    const key = c.post ? `Post:${c.post}` : c.reel ? `Reel:${c.reel}` : null;
    if (key) commentCounts.set(key, (commentCounts.get(key) || 0) + 1);
  });

  /* ---------- delete / detach ---------- */
  await Promise.all([
    // their own content (+ comments/reposts attached to it)
    Post.deleteMany({ user: uid }),
    Reel.deleteMany({ user: uid }),
    Story.deleteMany({ user: uid }),
    require('../models/highlight.model').deleteMany({ user: uid }),
    Story.updateMany({ mentions: uid }, { $pull: { mentions: uid } }),
    Comment.deleteMany({
      $or: [{ user: uid }, { post: { $in: postIds } }, { reel: { $in: reelIds } }],
    }),
    Post.deleteMany({ repostOf: { $in: [...postIds, ...reelIds] } }),
    Note.deleteMany({ user: uid }),
    require('./analytics.service').deleteUserEvents(uid),
    // Refresh-token sessions (device + IP records).
    Session.deleteMany({ user: uid }),
    Listing.deleteMany({ seller: uid }),
    Group.deleteMany({ creator: uid }),
    GroupPost.deleteMany({ $or: [{ author: uid }, { group: { $in: ownGroupIds } }] }),
    Event.deleteMany({ host: uid }),
    Notification.deleteMany({ $or: [{ recipient: uid }, { sender: uid }] }),
    Report.deleteMany({ $or: [{ reporter: uid }, { targetUser: uid }] }),
    Otp.deleteMany({ $or: [{ email: user.email }, { user: uid }] }),

    // messages: everything they sent, plus whole 1-to-1 conversations
    Message.deleteMany({ $or: [{ sender: uid }, { chat: { $in: directChatIds } }] }),
    Chat.deleteMany({ _id: { $in: directChatIds } }),
    Chat.updateMany(
      { _id: { $in: groupChatIds } },
      { $pull: { participants: uid, admins: uid, historyFrom: { user: uid } } }
    ),
    Message.updateMany(
      { $or: [{ 'readBy.user': uid }, { deletedFor: uid }] },
      { $pull: { readBy: { user: uid }, deletedFor: uid } }
    ),

    // their footprint on other people's content: undo their likes (and
    // fix those counts), drop their saves, and drop everyone's likes and
    // saves of their own content and of reposts of it.
    engagement.removeForUser(uid, { Post, Reel }),
    engagement.removeForTargets([...postIds, ...reelIds, ...repostIds]),
    Comment.updateMany({ likes: uid }, { $pull: { likes: uid }, $inc: { likesCount: -1 } }),
    Comment.updateMany({ mentions: uid }, { $pull: { mentions: uid } }),
    Story.updateMany(
      { $or: [{ seenBy: uid }, { 'reactions.user': uid }] },
      { $pull: { seenBy: uid, reactions: { user: uid } } }
    ),
    Group.updateMany(
      { $or: [{ members: uid }, { admins: uid }] },
      { $pull: { members: uid, admins: uid } }
    ),
    Event.updateMany(
      { $or: [{ attendees: uid }, { invited: uid }] },
      { $pull: { attendees: uid, invited: uid } }
    ),
    User.updateMany(
      { 'repostedReels.reel': { $in: reelIds } },
      { $pull: { repostedReels: { reel: { $in: reelIds } } } }
    ),

    graph.deleteUserGraph(String(uid)),
  ]);

  // Comment counters on other people's posts/reels they commented on.
  await Promise.all(
    [...commentCounts].map(([key, n]) => {
      const [model, id] = key.split(':');
      const M = model === 'Post' ? Post : Reel;
      return M.updateOne(
        { _id: id, commentsCount: { $gte: n } },
        { $inc: { commentsCount: -n } }
      );
    })
  );

  // Groups they were the only admin of get a new one (empty groups go).
  for (const chatId of groupChatIds) await ensureAdmin(chatId);

  await User.deleteOne({ _id: uid });

  const reelKeys = reels.map((r) => r.videoKey).filter(Boolean);
  const [mediaDeleted, streamFilesDeleted] = await Promise.all([
    deleteS3Keys(s3Keys),
    // Each reel's HLS folder (index + renditions + segments).
    deleteS3Prefixes(reelKeys.map(reelHlsPrefix)),
    MediaTranscode.deleteMany({ videoKey: { $in: reelKeys } }),
  ]);
  logger.info('Account deleted', {
    userId: String(uid),
    posts: postIds.length,
    reels: reelIds.length,
    stories: storyIds.length,
    chats: directChatIds.length,
    mediaDeleted,
    streamFilesDeleted,
  });

  return { userId: String(uid), mediaDeleted: mediaDeleted + streamFilesDeleted };
};

module.exports = { deleteAccountData };
