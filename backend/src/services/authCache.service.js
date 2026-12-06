/**
 * ======================================================
 * AUTH USER CACHE
 * ======================================================
 * Every authenticated request (REST, admin, socket handshake) needs the
 * caller's user record to check bans, suspensions, password changes and
 * session version. Loading it from MongoDB each time is one query per
 * request; this keeps a small snapshot in Redis instead.
 *
 * Only SNAPSHOT_FIELDS are cached, and `req.user` is a hydrated User
 * document holding just those fields. Code that needs anything else
 * must load it from the database (and none may call req.user.save()).
 *
 * Freshness: the User model invalidates the entry whenever a write
 * touches one of these fields (see user.model.js), so bans, password
 * changes and "log out everywhere" apply on the very next request.
 * TTL bounds staleness if an invalidation is ever missed (e.g. Redis was
 * unreachable at write time).
 *
 * Redis down: reads fall back to MongoDB, as before this cache existed.
 */
const redis = require('../config/redis');
const logger = require('../utils/logger');

const TTL_SECONDS = 60;
const key = (userId) => `auth_user:${userId}`;

// Everything verifyAuthToken checks, plus the req.user / socket.user
// fields controllers read (username, email, role, privacy toggles).
const SNAPSHOT_FIELDS = [
  'username',
  'name',
  'email',
  'role',
  'profilePicture',
  'isVerified',
  'isPrivate',
  'activityStatusVisible',
  'showReadReceipts',
  'tokenVersion',
  'passwordChangedAt',
  'isBanned',
  'isSuspended',
  'suspendedUntil',
];
const SNAPSHOT_SET = new Set(SNAPSHOT_FIELDS);

// Required lazily: user.model.js requires this module for its hooks.
const UserModel = () => require('../models/user.model');

/** The caller's user (snapshot fields only), or null if none. */
const getAuthUser = async (userId) => {
  const User = UserModel();

  try {
    const cached = await redis.get(key(userId));
    if (cached) return User.hydrate(JSON.parse(cached));
  } catch {
    // Redis unavailable: fall through to MongoDB.
  }

  const user = await User.findById(userId).select(SNAPSHOT_FIELDS.join(' ')).lean();
  if (!user) return null;

  try {
    await redis.set(key(userId), JSON.stringify(user), 'EX', TTL_SECONDS);
  } catch {
    // Not cached this time; harmless.
  }
  return User.hydrate(user);
};

const invalidate = async (userIds) => {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(String))];
  if (!ids.length) return;
  try {
    await redis.del(...ids.map(key));
  } catch (err) {
    logger.warn('auth cache invalidation failed (entries expire on their own)', {
      error: err.message,
      count: ids.length,
    });
  }
};

/**
 * Does this update (a Mongoose update object or pipeline) touch any
 * cached field? Handles plain `{ field: v }`, operators like
 * `{ $set: { 'field.sub': v } }`, and treats pipelines as "yes".
 */
const updateTouchesSnapshot = (update) => {
  if (!update) return false;
  if (Array.isArray(update)) return true;
  const touches = (path) => SNAPSHOT_SET.has(String(path).split('.')[0]);
  return Object.entries(update).some(([k, v]) =>
    k.startsWith('$')
      ? v && typeof v === 'object' && Object.keys(v).some(touches)
      : touches(k)
  );
};

module.exports = {
  SNAPSHOT_FIELDS,
  TTL_SECONDS,
  getAuthUser,
  invalidate,
  updateTouchesSnapshot,
};
