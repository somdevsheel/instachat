const mongoose = require('mongoose');

/**
 * ======================================================
 * SESSION (REFRESH TOKEN)
 * ======================================================
 * One per logged-in device for clients using short-lived access tokens
 * (see services/session.service.js). Only SHA-256 hashes of refresh
 * tokens are stored, never the tokens themselves.
 */
const sessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Current refresh token.
    tokenHash: { type: String, required: true, unique: true },

    // The token it replaced, kept to tell a harmless concurrent refresh
    // (within the grace window) from replay of a stolen, already-used
    // token (afterwards: the session is ended).
    prevTokenHash: { type: String, default: null, index: { sparse: true } },
    // The current token, encrypted with a key derived from the previous
    // one, so a concurrent request holding the previous token can be
    // given the same new token during the grace window.
    graceNext: { type: String, default: null },
    rotatedAt: { type: Date, default: null },

    // 'refresh' (token in the response body, mobile) or 'cookie' (web).
    mode: { type: String, enum: ['refresh', 'cookie'], required: true },

    // user.tokenVersion at login; "log out everywhere" bumps it.
    tokenVersion: { type: Number, default: 0 },

    userAgent: { type: String, default: '' },
    ip: { type: String, default: '' },
    // Client install id (X-Device-Id header), if sent.
    deviceId: { type: String, default: null },
    lastUsedAt: { type: Date, default: Date.now },

    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// MongoDB removes expired sessions on its own.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
