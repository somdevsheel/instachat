const mongoose = require('mongoose');

/**
 * ======================================================
 * ADMIN ACTION (AUDIT LOG)
 * ======================================================
 * One entry per moderation action: who did what, to whom, why, and
 * a snapshot of any content that was deleted (so a removal can still
 * be reviewed after the content itself is gone).
 *
 * Append-only: nothing in the app updates or deletes entries, and every
 * field is immutable once written.
 */
const ACTIONS = [
  'user.ban',
  'user.unban',
  'user.suspend',
  'user.delete',
  'post.delete',
  'reel.delete',
  'story.delete',
  'comment.delete',
  'report.dismiss',
  'report.remove_content',
  'report.warn_user',
  'report.suspend_user',
  'report.ban_user',
  'report.assign',
];

const TARGET_TYPES = ['user', 'post', 'reel', 'story', 'comment', 'report'];

const adminActionSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    // Kept as text: the actor's account may later be deleted.
    actorUsername: { type: String, default: '', immutable: true },
    actorRole: { type: String, default: '', immutable: true },

    action: { type: String, enum: ACTIONS, required: true, immutable: true },

    targetType: { type: String, enum: TARGET_TYPES, required: true, immutable: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    // The account affected (the user acted on, or the content's owner).
    targetUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
    targetUsername: { type: String, default: '', immutable: true },

    reason: { type: String, maxlength: 1000, default: '', immutable: true },
    // Action-specific facts, e.g. { days, suspendedUntil } or a
    // snapshot of deleted content { caption, mediaType, ... }.
    details: { type: mongoose.Schema.Types.Mixed, default: {}, immutable: true },

    requestId: { type: String, default: '', immutable: true },
    ip: { type: String, default: '', immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

adminActionSchema.index({ createdAt: -1 });
adminActionSchema.index({ actor: 1, createdAt: -1 });
adminActionSchema.index({ targetUser: 1, createdAt: -1 });
adminActionSchema.index({ action: 1, createdAt: -1 });

adminActionSchema.statics.ACTIONS = ACTIONS;

module.exports = mongoose.model('AdminAction', adminActionSchema);
