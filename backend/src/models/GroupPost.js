/**
 * A post inside a community group (not the main feed): text and/or one
 * photo, visible to the group's members.
 */
const mongoose = require('mongoose');

const GroupPostSchema = new mongoose.Schema(
  {
    group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    text: { type: String, trim: true, maxlength: 2000, default: '' },
    image: {
      type: new mongoose.Schema({ key: String, url: String }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true }
);

// A group's feed, newest first.
GroupPostSchema.index({ group: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('GroupPost', GroupPostSchema);
