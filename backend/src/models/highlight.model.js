const mongoose = require('mongoose');

/**
 * A story highlight: a named set of the owner's stories (active or
 * archived) shown on their profile after the stories expire.
 */
const highlightSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: [30, 'Highlight title cannot exceed 30 characters'],
    },
    stories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Story' }],
    // Shown as the highlight's cover; defaults to its first story.
    cover: { type: mongoose.Schema.Types.ObjectId, ref: 'Story', default: null },
  },
  { timestamps: true }
);

highlightSchema.index({ user: 1, createdAt: 1 });
highlightSchema.index({ stories: 1 });

module.exports = mongoose.model('Highlight', highlightSchema);
