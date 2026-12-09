const mongoose = require('mongoose');

const StorySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    media: {
      type: {
        type: String,
        enum: ['image', 'video'],
        required: true,
      },
      key: {
        type: String,
        required: true,
      },
      url: {
        type: String,
        required: true,
      },
    },

    // ✅ NEW: Track who viewed this story
    seenBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        index: true,
      },
    ],

    reactions: [
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    emoji: {
      type: String, // ❤️ 😂 🔥
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
],


    // People tagged in the story (notified; may view it while active).
    mentions: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],

    // After this the story leaves the tray and lives on in the owner's
    // archive (and any highlights). Stories are no longer deleted when
    // they expire.
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

StorySchema.pre('validate', function (next) {
  if (!this.expiresAt) {
    this.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  }
  next();
});

StorySchema.index({ user: 1, createdAt: -1 });
// The tray: a user's stories that haven't expired.
StorySchema.index({ user: 1, expiresAt: -1 });

/** Still in the tray (not just in the archive). */
StorySchema.statics.isActive = (story) => !!story && new Date(story.expiresAt) > new Date();

module.exports = mongoose.model('Story', StorySchema);
