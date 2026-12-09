const mongoose = require('mongoose');

const GroupSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },

    coverImage: {
      type: String,
      default: null,
    },

    creator: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // Media key for coverImage (so it can be deleted with the group).
    coverKey: { type: String, default: null },
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    // Can edit the group and remove members/posts. The creator always can.
    admins: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

GroupSchema.index({ createdAt: -1 });
GroupSchema.index({ members: 1 });

module.exports = mongoose.model('Group', GroupSchema);
