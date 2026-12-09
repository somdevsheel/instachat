/**
 * ======================================================
 * SESSIONS: SHORT-LIVED ACCESS TOKENS + ROTATING REFRESH TOKENS
 * ======================================================
 * Clients opt in with the `X-Auth-Mode` header on login:
 *   - `refresh`: the refresh token is returned in the JSON body
 *     (mobile app; stored in the OS keychain).
 *   - `cookie`:  the refresh token is set as an httpOnly cookie scoped
 *     to /api/v1/auth (web app; unreadable by page scripts).
 * Without the header, login returns a single long-lived token as
 * before, so app builds that predate refresh tokens keep working.
 *
 * Access tokens (JWT, ACCESS_TOKEN_TTL, default 15m) carry the session
 * id (`sid`). POST /auth/refresh exchanges a refresh token for a new
 * access token AND a new refresh token (rotation). Presenting a refresh
 * token that was already rotated away is treated as theft and ends the
 * session, except within GRACE_MS, where it is a client sending two
 * refreshes at once: that request gets the same new token.
 */
const crypto = require('crypto');
const Session = require('../models/session.model');
const { getAuthUser } = require('./authCache.service');
const logger = require('../utils/logger');

const REFRESH_TTL_DAYS = () => Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 30;
const MAX_SESSION_DAYS = () => Number(process.env.SESSION_MAX_DAYS) || 180;
const GRACE_MS = 30 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const MODES = ['refresh', 'cookie'];
const COOKIE_PATH = '/api/v1/auth';

/**
 * Cookie name: 'rt', or 'rt_<client>' when the request sends
 * `X-Auth-Client: <client>` (e.g. admin). Browser apps that talk to the
 * same API host (web app, admin panel) would otherwise overwrite each
 * other's session cookie.
 */
const cookieName = (req) => {
  const client = String(req.get('X-Auth-Client') || '').toLowerCase();
  return /^[a-z]{1,16}$/.test(client) ? `rt_${client}` : 'rt';
};

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const newRefreshToken = () => crypto.randomBytes(32).toString('base64url');

const sessionError = (message, statusCode = 401) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/* ---------- grace-window encryption ---------- */
const graceKey = (previousToken) =>
  crypto.createHash('sha256').update(`refresh-grace:${previousToken}`).digest();

const sealForPrevious = (nextToken, previousToken) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', graceKey(previousToken), iv);
  const ct = Buffer.concat([cipher.update(nextToken, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.');
};

const openWithPrevious = (sealed, previousToken) => {
  try {
    const [iv, tag, ct] = sealed.split('.').map((p) => Buffer.from(p, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', graceKey(previousToken), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};

/* ---------- request helpers ---------- */

/** 'refresh' | 'cookie' | null (legacy long-lived token). */
const requestedMode = (req) => {
  const mode = String(req.get('X-Auth-Mode') || '').toLowerCase();
  return MODES.includes(mode) ? mode : null;
};

const readCookie = (req, name) => {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
};

const cookieOptions = () => {
  const sameSite = (process.env.REFRESH_COOKIE_SAMESITE || 'lax').toLowerCase();
  return {
    httpOnly: true,
    // SameSite=None requires Secure; otherwise Secure in production.
    secure: sameSite === 'none' || process.env.NODE_ENV === 'production',
    sameSite,
    path: COOKIE_PATH,
  };
};

const setRefreshCookie = (req, res, token, expiresAt) =>
  res.cookie(cookieName(req), token, { ...cookieOptions(), expires: expiresAt });

const clearRefreshCookie = (req, res) => res.clearCookie(cookieName(req), cookieOptions());

/** The refresh token a request presents (body for mobile, cookie for web). */
const presentedRefreshToken = (req) => {
  const fromBody = req.body?.refreshToken;
  if (typeof fromBody === 'string' && fromBody) return { token: fromBody, via: 'body' };
  const fromCookie = readCookie(req, cookieName(req));
  if (fromCookie) return { token: fromCookie, via: 'cookie' };
  return null;
};

const slidingExpiry = (createdAt) =>
  new Date(
    Math.min(Date.now() + REFRESH_TTL_DAYS() * DAY, new Date(createdAt).getTime() + MAX_SESSION_DAYS() * DAY)
  );

/* ---------- lifecycle ---------- */

const createSession = async (user, req, mode) => {
  const refreshToken = newRefreshToken();
  const now = new Date();
  const session = await Session.create({
    user: user._id,
    tokenHash: sha256(refreshToken),
    mode,
    tokenVersion: user.tokenVersion || 0,
    userAgent: String(req.get('User-Agent') || '').slice(0, 300),
    ip: req.ip || '',
    deviceId: require('./moderation.service').deviceIdOf(req),
    lastUsedAt: now,
    expiresAt: slidingExpiry(now),
  });
  return { session, refreshToken };
};

/** Throws (401/403) unless this session's user may still be signed in. */
const assertSessionUserValid = async (session) => {
  const user = await getAuthUser(session.user);
  if (!user) throw sessionError('User no longer exists');
  if ((user.tokenVersion || 0) !== (session.tokenVersion || 0)) {
    throw sessionError('Session expired. Please log in again.');
  }
  if (user.passwordChangedAt && user.passwordChangedAt > session.createdAt) {
    throw sessionError('Password changed recently. Please log in again.');
  }
  if (user.isBanned) throw sessionError('Your account has been banned', 403);
  if (user.isSuspended && (!user.suspendedUntil || user.suspendedUntil > new Date())) {
    throw sessionError('Your account is suspended', 403);
  }
  return user;
};

/**
 * Exchange a refresh token. Returns { user, session, refreshToken }
 * (refreshToken is the new one). Throws a 401/403 error otherwise.
 */
const rotate = async (presentedToken, req) => {
  if (typeof presentedToken !== 'string' || presentedToken.length > 200) {
    throw sessionError('Invalid session');
  }
  const presentedHash = sha256(presentedToken);
  const nextToken = newRefreshToken();
  const now = new Date();

  // Atomic: of two requests racing with the same token, one wins here.
  const current = await Session.findOne({ tokenHash: presentedHash, expiresAt: { $gt: now } })
    .select('createdAt')
    .lean();
  const session = current
    ? await Session.findOneAndUpdate(
        { tokenHash: presentedHash, expiresAt: { $gt: now } },
        {
          $set: {
            tokenHash: sha256(nextToken),
            prevTokenHash: presentedHash,
            graceNext: sealForPrevious(nextToken, presentedToken),
            rotatedAt: now,
            lastUsedAt: now,
            ip: req.ip || '',
            expiresAt: slidingExpiry(current.createdAt),
          },
        },
        { new: true }
      ).lean()
    : null;

  if (session) {
    try {
      const user = await assertSessionUserValid(session);
      return { user, session, refreshToken: nextToken };
    } catch (err) {
      await Session.deleteOne({ _id: session._id });
      throw err;
    }
  }

  // Not current: maybe the token this session just rotated away from.
  const previous = await Session.findOne({ prevTokenHash: presentedHash }).lean();
  if (!previous) throw sessionError('Invalid session');

  const withinGrace = previous.rotatedAt && now - new Date(previous.rotatedAt) <= GRACE_MS;
  const sameNext = withinGrace && previous.graceNext && openWithPrevious(previous.graceNext, presentedToken);
  if (sameNext) {
    const user = await assertSessionUserValid(previous);
    return { user, session: previous, refreshToken: sameNext };
  }

  // A rotated-away token used again later: assume it was stolen.
  await Session.deleteOne({ _id: previous._id });
  logger.warn('Refresh token reuse detected; session ended', {
    sessionId: String(previous._id),
    userId: String(previous.user),
    ip: req.ip,
    requestId: req.id,
  });
  throw sessionError('Session expired. Please log in again.');
};

const endSession = (sessionId) =>
  sessionId ? Session.deleteOne({ _id: sessionId }) : Promise.resolve();

const endAllSessions = (userId) => Session.deleteMany({ user: userId });

module.exports = {
  requestedMode,
  presentedRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  createSession,
  rotate,
  endSession,
  endAllSessions,
};
