const mongoose = require('mongoose');

const EventSchema = new mongoose.Schema(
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

    date: {
      type: Date,
      required: true,
    },

    location: {
      type: String,
      trim: true,
      default: '',
    },

    host: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    coverKey: { type: String, default: null },
    attendees: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    // People the host (or attendees) invited; they get a notification.
    invited: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Set once the "starts soon" reminder went out (jobs/eventReminders.js).
    reminderSentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

EventSchema.index({ date: 1 });
EventSchema.index({ reminderSentAt: 1, date: 1 });

module.exports = mongoose.model('Event', EventSchema);
