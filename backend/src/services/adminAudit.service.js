/**
 * ======================================================
 * ADMIN AUDIT LOG
 * ======================================================
 * record() is called by every admin write after it succeeds. A failure
 * to write the log never undoes or fails the action that already
 * happened, but it is logged as an error and sent to error reporting
 * so a gap in the audit trail is noticed.
 */
const AdminAction = require('../models/adminAction.model');
const logger = require('../utils/logger');
const errorReporter = require('../utils/errorReporter');

const MAX_SNAPSHOT_TEXT = 2000;

const clip = (text) => {
  if (typeof text !== 'string') return '';
  return text.length > MAX_SNAPSHOT_TEXT ? `${text.slice(0, MAX_SNAPSHOT_TEXT)}…` : text;
};

/** Facts about content worth keeping after it is deleted. */
const snapshotOf = (type, doc) => {
  if (!doc) return {};
  switch (type) {
    case 'post':
      return {
        caption: clip(doc.caption),
        mediaType: doc.media?.type || null,
        mediaKey: doc.media?.originalKey || null,
        hashtags: doc.hashtags || [],
        likesCount: doc.likesCount || 0,
        commentsCount: doc.commentsCount || 0,
        postedAt: doc.createdAt || null,
      };
    case 'reel':
      return {
        caption: clip(doc.caption),
        videoKey: doc.videoKey || null,
        viewsCount: doc.viewsCount || 0,
        likesCount: doc.likesCount || 0,
        postedAt: doc.createdAt || null,
      };
    case 'story':
      return {
        mediaType: doc.media?.type || null,
        mediaKey: doc.media?.key || null,
        postedAt: doc.createdAt || null,
      };
    case 'comment':
      return {
        content: clip(doc.content),
        post: doc.post || null,
        reel: doc.reel || null,
        postedAt: doc.createdAt || null,
      };
    case 'user':
      return {
        username: doc.username,
        email: doc.email,
        joinedAt: doc.createdAt || null,
      };
    default:
      return {};
  }
};

/**
 * @param {import('express').Request} req  admin request (req.user = actor)
 * @param {object} entry { action, targetType, targetId, targetUser?,
 *                         targetUsername?, reason?, details? }
 */
const record = async (req, entry) => {
  try {
    await AdminAction.create({
      actor: req.user._id,
      actorUsername: req.user.username || '',
      actorRole: req.user.role || '',
      requestId: req.id || '',
      ip: req.ip || '',
      ...entry,
      reason: clip(entry.reason),
    });
  } catch (err) {
    logger.error('ADMIN AUDIT LOG WRITE FAILED', {
      error: err.message,
      action: entry.action,
      targetId: String(entry.targetId),
      actor: String(req.user?._id),
      requestId: req.id,
    });
    errorReporter.capture(err, { requestId: req.id, action: entry.action });
  }
};

module.exports = { record, snapshotOf };
