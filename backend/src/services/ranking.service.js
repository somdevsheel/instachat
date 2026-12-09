const crypto = require('crypto');
const Post = require('../models/Post');
const Reel = require('../models/Reel');
const User = require('../models/user.model');
const graph = require('./graph.service');
const access = require('./access.service');
const redis = require('../config/redis');
const logger = require('../utils/logger');

/**
 * ======================================================
 * RANKED FEEDS ("For You" and Explore)
 * ======================================================
 * Candidates: posts from the last WINDOW_DAYS, in two buckets:
 *   followed  - people the viewer follows, and the viewer's own posts
 *   discovery - everyone else the viewer may see (no reposts, no banned
 *               accounts, nothing blocked / muted / private-not-followed)
 * Each bucket is ranked by score() (engagement, decayed by age). "For You"
 * mixes them 2:1 (followed : discovery); Explore is discovery only, with
 * media, and Explore reels ranks reels the same way. Then no author gets
 * more than 2 of any 10 consecutive slots.
 *
 * Scores move as people like and comment, so a ranked list can't be paged
 * with a timestamp cursor. The ranking for one scroll session is saved in
 * Redis (SESSION_TTL) and paged with an offset cursor ("r1.<...>"). After
 * the ranked posts, "For You" carries on with older posts, newest first,
 * through the normal timestamp cursor. A new first-page request (opening
 * the app, pull-to-refresh) ranks again.
 *
 * If Redis is unavailable the ranking is rebuilt for each page; the order
 * may shift slightly between pages (clients already drop repeats).
 */
const WINDOW_DAYS = 7;
const CANDIDATES_PER_BUCKET = 300;
const SESSION_TTL = 30 * 60;
const MIX_PATTERN = ['followed', 'followed', 'discovery'];
const AUTHOR_CAP = { max: 2, window: 10 };
const CANDIDATE_FIELDS = '_id user createdAt likesCount commentsCount shareCount viewsCount';
const MODES = ['for_you', 'explore', 'explore_reels'];

/* ---------------- pure ranking steps (unit-tested) ---------------- */

/**
 * Engagement per hour of age, gently decayed (gravity 1.5). Higher first.
 * Views (reels only) count a little: watching is cheaper than liking.
 */
const score = (post, now = Date.now()) => {
  const ageHours = Math.max(0, (now - new Date(post.createdAt).getTime()) / 3.6e6);
  const engagement =
    (post.likesCount || 0) +
    2 * (post.commentsCount || 0) +
    3 * (post.shareCount || 0) +
    0.1 * (post.viewsCount || 0);
  return (engagement + 1) / Math.pow(ageHours + 2, 1.5);
};

const rank = (posts, now = Date.now()) =>
  posts
    .map((p) => ({ p, s: score(p, now) }))
    .sort((a, b) => b.s - a.s || new Date(b.p.createdAt) - new Date(a.p.createdAt))
    .map((x) => x.p);

/** Merge ranked lists by MIX_PATTERN; when one runs out, the rest follow. */
const interleave = (lists, pattern = MIX_PATTERN) => {
  const queues = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, [...v]]));
  const out = [];
  let i = 0;
  while (Object.values(queues).some((q) => q.length)) {
    const want = pattern[i % pattern.length];
    i += 1;
    const q = queues[want]?.length ? queues[want] : Object.values(queues).find((x) => x.length);
    out.push(q.shift());
  }
  return out;
};

/**
 * Reorder so no author has more than `max` posts in any `window` consecutive
 * slots, keeping the ranked order otherwise. If only over-cap authors are
 * left, they go in anyway (better than dropping posts).
 */
const spreadAuthors = (posts, { max, window } = AUTHOR_CAP) => {
  const pending = [...posts];
  const out = [];
  const author = (p) => String(p.user?._id || p.user);
  while (pending.length) {
    const recent = out.slice(-(window - 1)).map(author);
    const idx = pending.findIndex((p) => recent.filter((a) => a === author(p)).length < max);
    out.push(pending.splice(idx === -1 ? 0 : idx, 1)[0]);
  }
  return out;
};

/* ---------------- cursors ---------------- */

const RANK_CURSOR = /^r1\.([A-Za-z0-9_-]{1,200})$/;

const encodeRankCursor = (sessionId, offset) =>
  `r1.${Buffer.from(JSON.stringify({ s: sessionId, o: offset })).toString('base64url')}`;

const decodeRankCursor = (cursor) => {
  const m = typeof cursor === 'string' && RANK_CURSOR.exec(cursor);
  if (!m) return null;
  try {
    const { s, o } = JSON.parse(Buffer.from(m[1], 'base64url').toString());
    if (typeof s !== 'string' || !/^[a-f\d]{16}$/.test(s)) return null;
    if (!Number.isInteger(o) || o < 0 || o > 10000) return null;
    return { sessionId: s, offset: o };
  } catch {
    return null;
  }
};

const isRankCursor = (cursor) => decodeRankCursor(cursor) !== null;

/* ---------------- building a ranking ---------------- */

const bannedIds = async () =>
  (await User.find({ isBanned: true }).select('_id').lean()).map((u) => u._id.toString());

const buildRanking = async (viewerId, mode) => {
  const viewer = String(viewerId);
  const now = Date.now();
  const since = new Date(now - WINDOW_DAYS * 24 * 3600 * 1000);

  const [following, excluded, banned] = await Promise.all([
    graph.getFollowingIds(viewer),
    access.getFeedExcludedAuthorIds(viewer),
    bannedIds(),
  ]);
  const excludedSet = new Set([...excluded, ...banned]);
  const followed = [...following, viewer].filter((id) => !excludedSet.has(id));

  const Model = mode === 'explore_reels' ? Reel : Post;
  const find = (filter) =>
    Model.find({ createdAt: { $gte: since }, ...filter })
      .select(CANDIDATE_FIELDS)
      .sort({ createdAt: -1, _id: -1 })
      .limit(CANDIDATES_PER_BUCKET)
      .lean();

  const notFollowed = { user: { $nin: [...excludedSet, ...followed] } };
  const discoveryFilter = {
    for_you: { ...notFollowed, repostOf: null },
    explore: { ...notFollowed, repostOf: null, 'media.type': { $in: ['image', 'video'] } },
    explore_reels: { ...notFollowed, isActive: { $ne: false } },
  }[mode];
  const [followedPosts, discoveryPosts] = await Promise.all([
    mode === 'for_you' ? find({ user: { $in: followed } }) : [],
    find(discoveryFilter),
  ]);

  const ordered =
    mode === 'for_you'
      ? interleave({ followed: rank(followedPosts, now), discovery: rank(discoveryPosts, now) })
      : rank(discoveryPosts, now);

  // Where the newest-first continuation starts: older than every ranked
  // post, so nothing repeats. (If a bucket hit its cap, the posts between
  // its oldest and this point are skipped.)
  const oldest = (list) =>
    list.length === CANDIDATES_PER_BUCKET ? new Date(list[list.length - 1].createdAt) : since;
  const boundary = new Date(
    Math.min(oldest(followedPosts).getTime(), oldest(discoveryPosts).getTime(), since.getTime())
  );

  return { ids: spreadAuthors(ordered).map((p) => p._id.toString()), boundary: boundary.getTime() };
};

const sessionKey = (viewerId, mode, sessionId) => `rank:${mode}:${viewerId}:${sessionId}`;

const loadSession = async (key) => {
  try {
    const raw = await redis.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    logger.warn('Ranked feed session unavailable; re-ranking', { err: err.message });
    return null;
  }
};

const saveSession = async (key, ranking) => {
  try {
    await redis.set(key, JSON.stringify(ranking), 'EX', SESSION_TTL);
  } catch (err) {
    logger.warn('Could not save ranked feed session', { err: err.message });
  }
};

/**
 * One page of a ranked feed: { ids, nextCursor, hasMore }, or null when
 * there is nothing to rank (the caller then serves the plain newest-first
 * feed). For "for_you", once the ranking is used up, nextCursor is a normal
 * timestamp cursor (utils/cursor.js) for posts older than the ranked ones.
 */
const getRankedPage = async (viewerId, { mode = 'for_you', cursor = null, limit = 10 } = {}) => {
  if (!MODES.includes(mode)) throw new Error(`Unknown ranking mode: ${mode}`);
  const viewer = String(viewerId);
  const parsed = decodeRankCursor(cursor);

  let sessionId = parsed?.sessionId;
  let ranking = sessionId ? await loadSession(sessionKey(viewer, mode, sessionId)) : null;
  if (!ranking) {
    ranking = await buildRanking(viewer, mode);
    sessionId = sessionId || crypto.randomBytes(8).toString('hex');
    await saveSession(sessionKey(viewer, mode, sessionId), ranking);
  }

  const offset = parsed?.offset || 0;
  if (offset === 0 && ranking.ids.length === 0) return null;

  const ids = ranking.ids.slice(offset, offset + limit);
  const next = offset + ids.length;
  let nextCursor = null;
  if (next < ranking.ids.length) {
    nextCursor = encodeRankCursor(sessionId, next);
  } else if (
    mode === 'for_you' &&
    (await Post.exists({ createdAt: { $lt: new Date(ranking.boundary) } }))
  ) {
    // Carry on newest-first with older posts. Strictly older than the
    // boundary (id 0 sorts below every real id).
    nextCursor = `${ranking.boundary}_${'0'.repeat(24)}`;
  }
  return { ids, nextCursor, hasMore: nextCursor !== null };
};

module.exports = {
  WINDOW_DAYS,
  score,
  rank,
  interleave,
  spreadAuthors,
  encodeRankCursor,
  decodeRankCursor,
  isRankCursor,
  getRankedPage,
};
