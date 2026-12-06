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

    hashtags: [
      {
        type: String,
        trim: true,
        index: true,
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

            // Optional (future use)
            thumbnail: {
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
    likes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],

    likesCount: {
      type: Number,
      default: 0,
    },

    comments: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
          required: true,
        },
        text: {
          type: String,
          required: true,
          trim: true,
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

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
PostSchema.index({ hashtags: 1 });

module.exports = mongoose.model('Post', PostSchema);
