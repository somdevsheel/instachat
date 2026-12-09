const mongoose = require('mongoose');

const PostSchema = new mongoose.Schema(
  {
    /* ==============================
       CORE POST INFO
    ============================== */
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    caption: {
      type: String,
      trim: true,
      maxlength: 2200,
      default: '',
    },

    location: {
      type: String,
      trim: true,
      default: '',
    },

    // Lowercase, without '#' (utils/extractHashtags.js).
    hashtags: [
      {
        type: String,
        trim: true,
      },
    ],

    /* ==============================
       MEDIA (S3 + CLOUDINARY/CDN)
    ============================== */
    media: {
      type: new mongoose.Schema(
        {
          type: {
            type: String,
            enum: ['image', 'video'],
            required: true,
          },

          // Raw S3 key (private upload reference)
          originalKey: {
            type: String,
            required: true,
          },

          // Public CDN URLs
          variants: {
            original: {
              type: String,
              required: true,
            },

            // Resized copies from lambdas/imageProcessor.js (150px and
            // 1080px webp; a video's poster frame in thumbnail). Set when
            // IMAGE_VARIANTS=on; clients fall back to original if missing.
            thumbnail: {
              type: String,
              default: null,
            },
            medium: {
              type: String,
              default: null,
            },
          },
        },
        { _id: false }
      ),
      required: false,
      default: undefined,
    },

    /* ==============================
       ENGAGEMENT
    ============================== */
    // Who liked it: Like documents ({ target: <id> }); see
    // scripts/migrateLikesAndSaves.js for the old embedded array.
    likesCount: {
      type: Number,
      default: 0,
    },

    // Comments are Comment documents ({ post: <id> }); see
    // scripts/migrateEmbeddedComments.js for the old embedded array.

    commentsCount: {
      type: Number,
      default: 0,
    },

    shareCount: {
      type: Number,
      default: 0,
    },

    /* ==============================
       REPOST (reshares a Post or Reel)
    ============================== */
    repostOf: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: 'repostOfModel',
    },

    repostOfModel: {
      type: String,
      enum: ['Post', 'Reel'],
    },

    // Set when the owner edits the caption (shown as "Edited").
    editedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

/* ==============================
   INDEXES (PERFORMANCE)
============================== */
// Feed pages on (createdAt, _id) — see utils/cursor.js. _id must be in
// the index or Mongo sorts every matching post in memory.
PostSchema.index({ createdAt: -1, _id: -1 });
PostSchema.index({ user: 1, createdAt: -1, _id: -1 });
// Hashtag pages (/tags/:tag), newest first.
PostSchema.index({ hashtags: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('Post', PostSchema);
