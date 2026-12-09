const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: [
        'like',
        'comment',
        'follow',
        'follow_request',
        'message',
        'mention',
        'repost',
        'story_mention',
        'event_invite',
        'event_reminder',
        'group_post',
      ],
      required: true,
    },
    post: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
    },
    story: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Story',
    },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event' },
    group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group' },
    message: {
      type: String,
      required: true,
    },
    read: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for performance
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, read: 1 });
notificationSchema.index({ recipient: 1, type: 1, post: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
