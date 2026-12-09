const mongoose = require('mongoose');

/**
 * ======================================================
 * REEL MODEL (INSTAGRAM-STYLE)
 * ======================================================
 * - Short-form vertical video content
 * - Engagement: likes, comments, shares, views
 * - Audio/music support
 */

const ReelSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    caption: {
      type: String,
      trim: true,
      maxlength: [2200, 'Caption cannot exceed 2200 characters'],
    },

    /* =========================
       VIDEO DATA
    ========================= */
    videoKey: {
      type: String,
      required: [true, 'Video S3 key is required'],
    },

    videoUrl: {
      type: String,
      required: [true, 'Video URL is required'],
    },

    thumbnailUrl: {
      type: String,
      default: '',
    },

    // Adaptive (HLS) stream, set once MediaConvert has finished
    // (lambdas/reelTranscoder.js -> POST /internal/media-events). Absent
    // until then, and for reels from before streaming existed: clients play
    // videoUrl (the original MP4) in that case.
    hlsUrl: {
      type: String,
    },

    duration: {
      type: Number, // In seconds
      default: 0,
    },

    /* =========================
       ENGAGEMENT
    ========================= */
    // Who liked it: Like documents ({ target: <id> }); see
    // scripts/migrateLikesAndSaves.js for the old embedded array.
    likesCount: {
      type: Number,
      default: 0,
    },

    commentsCount: {
      type: Number,
      default: 0,
    },

    // Comments are Comment documents ({ reel: <id> }); see
    // scripts/migrateEmbeddedComments.js for the old embedded array.

    shareCount: {
      type: Number,
      default: 0,
    },

    viewsCount: {
      type: Number,
      default: 0,
    },

    /* =========================
       AUDIO
    ========================= */
    audioName: {
      type: String,
      default: 'Original Audio',
    },

    /* =========================
       STATUS
    ========================= */
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

/* =========================
   INDEXES
========================= */
// Reels feed: newest first, paged by (createdAt, _id) cursor.
ReelSchema.index({ createdAt: -1, _id: -1 });
ReelSchema.index({ viewsCount: -1, createdAt: -1 });
ReelSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('Reel', ReelSchema);