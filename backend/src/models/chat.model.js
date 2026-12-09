const mongoose = require('mongoose');

const chatSchema = new mongoose.Schema(
  {
    // Participants (1–1 or group)
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],

    // Last message preview (inbox)
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
    },

    // Chat type
    isGroup: {
      type: Boolean,
      default: false,
    },

    // Group name (only for groups; optional, clients fall back to
    // the members' names)
    groupName: {
      type: String,
      trim: true,
      maxlength: [60, 'Group name cannot exceed 60 characters'],
    },

    // Group admins: can rename, add/remove members and make admins.
    // A group always has at least one while it has members.
    admins: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },

    // Members added after the group was created only see messages from
    // when they joined (one entry per such member; the latest join).
    historyFrom: [
      {
        _id: false,
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        at: { type: Date, required: true },
      },
    ],
  },
  {
    timestamps: true,
  }
);

// 🔑 Indexes
chatSchema.index({ participants: 1 });
chatSchema.index({ isGroup: 1 });
chatSchema.index({ updatedAt: -1 });

module.exports = mongoose.model('Chat', chatSchema);
