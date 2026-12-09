const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    chat: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Chat',
      required: true,
      index: true,
    },

    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    // 1-to-1 chats: the other person. Group chats leave it empty and
    // use `recipients` instead.
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    // Group chats: everyone else in the group when it was sent (drives
    // their unread counts).
    recipients: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: undefined,
    },

    text: {
      type: String,
      maxlength: [4000, 'Message cannot exceed 4000 characters'],
      trim: true,
    },

    // ✅ STORY REPLY SUPPORT
    story: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Story',
      default: null,
    },

    // ✅ SHARED POST SUPPORT
    sharedPost: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      default: null,
    },

    // ✅ SHARED REEL SUPPORT
    sharedReel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Reel',
      default: null,
    },

    // ✅ ATTACHMENT SUPPORT (photo/video sent directly in a message)
    attachment: {
      type: new mongoose.Schema(
        {
          type: {
            type: String,
            enum: ['image', 'video'],
            required: true,
          },
          originalKey: {
            type: String,
            required: true,
          },
          variants: {
            original: {
              type: String,
              required: true,
            },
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

    type: {
      type: String,
      // system: group events ("X added Y"); sender is who did it.
      enum: ['text', 'image', 'video', 'shared_post', 'shared_reel', 'system'],
      default: 'text',
    },

    // The message this one replies to (same chat).
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },

    // One reaction per person; see chat.controller.js REACTIONS.
    reactions: [
      {
        _id: false,
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        emoji: { type: String, required: true },
      },
    ],

    // Recipients with a connected device when the message was sent, or
    // since (delivery.service.js). Read implies delivered.
    // "Message seller" from a marketplace listing.
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', default: null },

    deliveredTo: [
      {
        _id: false,
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        at: { type: Date, default: Date.now },
      },
    ],

    readBy: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        readAt: { type: Date, default: Date.now },
      },
    ],

    deletedForEveryone: { type: Boolean, default: false },
    deletedAt: Date,
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

// Chat history: filter by chat, page by (createdAt, _id) newest-first
// (walked in reverse). _id is included so the sort uses the index.
messageSchema.index({ chat: 1, createdAt: 1, _id: 1 });
// Unread badge: messages addressed to me.
messageSchema.index({ receiver: 1, createdAt: -1 });
messageSchema.index({ recipients: 1, createdAt: -1 }, { sparse: true });

module.exports = mongoose.model('Message', messageSchema);