/**
 * One row per (user, saved post or reel). Replaces the `savedPosts` /
 * `savedReels` arrays on the user document.
 */
const mongoose = require('mongoose');

const saveSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    target: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: 'kind' },
    kind: { type: String, enum: ['Post', 'Reel'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

saveSchema.index({ user: 1, target: 1 }, { unique: true });
// A user's saved list, newest save first.
saveSchema.index({ user: 1, kind: 1, createdAt: -1, _id: -1 });
// Clean-up when the saved item is deleted.
saveSchema.index({ target: 1 });

module.exports = mongoose.model('Save', saveSchema);
