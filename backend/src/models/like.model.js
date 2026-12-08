/**
 * One row per (user, liked post or reel). Replaces the `likes` arrays
 * that were embedded in Post and Reel documents and grew without limit.
 * The documents keep `likesCount`, updated alongside these rows.
 */
const mongoose = require('mongoose');

const likeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    target: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: 'kind' },
    kind: { type: String, enum: ['Post', 'Reel'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

// One like per user per item; also answers "who liked this".
likeSchema.index({ target: 1, user: 1 }, { unique: true });
// "Which of these did I like" and account deletion.
likeSchema.index({ user: 1, target: 1 });

module.exports = mongoose.model('Like', likeSchema);
