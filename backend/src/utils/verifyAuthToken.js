const jwt = require('jsonwebtoken');
const { getAuthUser } = require('../services/authCache.service');
const { isRevoked } = require('./authTokens');

/**
 * ======================================================
 * VERIFY AUTH TOKEN
 * ======================================================
 * Shared by REST auth, admin auth and the Socket.IO handshake so
 * every entry point enforces the same rules:
 * - valid signature / not expired
 * - user still exists
 * - token was issued after the last password change
 * - account is not banned or actively suspended
 *
 * Throws an Error with `statusCode` on failure, returns the user: a
 * User document holding only authCache.SNAPSHOT_FIELDS (served from
 * Redis when possible, so most requests skip MongoDB entirely).
 */
const authError = (message, statusCode = 401, code = 'SESSION_INVALID') => {
  const err = new Error(message);
  err.statusCode = statusCode;
  // SESSION_INVALID: the client must log in again.
  // TOKEN_EXPIRED: an access token from a refresh session ran out; the
  // client should call POST /auth/refresh and retry.
  err.code = code;
  return err;
};

const verifyAuthToken = async (rawToken) => {
  if (!rawToken || typeof rawToken !== 'string') {
    throw authError('No token');
  }

  const token = rawToken.startsWith('Bearer ')
    ? rawToken.slice(7).trim()
    : rawToken.trim();

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    // Only short-lived access tokens (with a session id) are refreshable;
    // an expired legacy token means logging in again, as before.
    if (err.name === 'TokenExpiredError' && jwt.decode(token)?.sid) {
      throw authError('Access token expired', 401, 'TOKEN_EXPIRED');
    }
    throw authError('Invalid or expired token');
  }

  const user = await getAuthUser(decoded.id);
  if (!user) {
    throw authError('User no longer exists');
  }

  if (user.changedPasswordAfter(decoded.iat)) {
    throw authError('Password changed recently. Please log in again.');
  }

  // "Log out everywhere" bumped the version after this token was issued.
  if ((decoded.tv || 0) !== (user.tokenVersion || 0)) {
    throw authError('Session expired. Please log in again.');
  }

  // This specific session was logged out.
  if (await isRevoked(decoded)) {
    throw authError('Session expired. Please log in again.');
  }

  if (user.isBanned) {
    throw authError('Your account has been banned', 403);
  }

  if (user.isSuspended) {
    const stillSuspended =
      !user.suspendedUntil || user.suspendedUntil > new Date();
    if (stillSuspended) {
      throw authError('Your account is suspended', 403);
    }
  }

  // Callers that need the token's claims (e.g. logout) read this.
  user.$locals.token = decoded;
  return user;
};

module.exports = verifyAuthToken;
