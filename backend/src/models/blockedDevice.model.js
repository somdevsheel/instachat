const mongoose = require('mongoose');

/**
 * ======================================================
 * BLOCKED DEVICE
 * ======================================================
 * Devices of banned accounts. Clients send a per-install id in the
 * X-Device-Id header; login and sign-up from a blocked device are
 * refused, so a banned user can't simply register a new account on the
 * same phone or browser. Unbanning the account lifts its blocks.
 */
const blockedDeviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true },
    // The banned account this device was seen on.
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    reason: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('BlockedDevice', blockedDeviceSchema);
