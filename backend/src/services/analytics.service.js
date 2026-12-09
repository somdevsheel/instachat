/**
 * ======================================================
 * PRODUCT ANALYTICS + CREATOR INSIGHTS
 * ======================================================
 * Events are stored in our own database (models/analyticsEvent.model.js),
 * so nothing about users leaves the platform and account deletion
 * removes them. ANALYTICS=off stops recording.
 *
 * - track(): server-side events, fire-and-forget (never fails a request).
 * - recordClientEvents(): batches from the apps (POST /analytics/events),
 *   limited to CLIENT_EVENTS and small, flat props.
 * - creatorInsights(): the account's own reach and engagement.
 * - productOverview(): admin dashboard (active users, funnels, events).
 */
const mongoose = require('mongoose');
const AnalyticsEvent = require('../models/analyticsEvent.model');
const logger = require('../utils/logger');

const SERVER_EVENTS = new Set([
  'signup',
  'login',
  'post_created',
  'reel_created',
  'story_created',
  'comment_created',
  'follow',
  'unfollow',
  'message_sent',
  'profile_view',
  'reel_view',
]);

// What the apps may send. Anything else in a batch is dropped.
const CLIENT_EVENTS = new Set([
  'app_open',
  'screen_view',
  'share',
  'link_copied',
  'search',
  'notification_open',
  'onboarding_step',
]);

const PLATFORMS = new Set(['web', 'ios', 'android', 'mobile']);
const MAX_BATCH = 50;
const MAX_PROPS = 10;

const enabled = () => String(process.env.ANALYTICS || 'on').toLowerCase() !== 'off';
const oid = (v) => (v && mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);

/** Flat props only: up to 10 keys, strings ≤ 100 chars, numbers, booleans. */
const cleanProps = (props) => {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(props).slice(0, MAX_PROPS)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 100);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
};

/**
 * Records a server-side event. Never throws or blocks the caller.
 * @param {string} name one of SERVER_EVENTS
 * @param {*} userId who did it
 * @param {object} [opts] { owner, props }
 */
const track = (name, userId, { owner = null, props } = {}) => {
  if (!enabled() || !SERVER_EVENTS.has(name)) return;
  // Your own profile/reel views aren't reach.
  if (owner && userId && String(owner) === String(userId) && /_view$/.test(name)) return;
  AnalyticsEvent.create({
    name,
    user: oid(userId),
    owner: oid(owner),
    platform: 'server',
    props: cleanProps(props),
  }).catch((err) => logger.warn(`analytics: ${err.message}`));
};

/** Stores a batch from an app. Returns how many events were kept. */
const recordClientEvents = async (userId, events, platform) => {
  if (!enabled() || !Array.isArray(events)) return 0;
  const plat = PLATFORMS.has(platform) ? platform : 'mobile';
  const now = Date.now();
  const docs = events
    .slice(0, MAX_BATCH)
    .filter((e) => e && typeof e.name === 'string' && CLIENT_EVENTS.has(e.name))
    .map((e) => {
      // Client clocks drift; accept the last 24h, else use now.
      const t = Date.parse(e.at);
      const at = Number.isFinite(t) && t <= now && t > now - 24 * 3600 * 1000 ? new Date(t) : new Date(now);
      return { name: e.name, user: oid(userId), platform: plat, props: cleanProps(e.props), at };
    });
  if (docs.length) await AnalyticsEvent.insertMany(docs, { ordered: false });
  return docs.length;
};

/* =========================
   HELPERS
========================= */

const DAY_MS = 24 * 3600 * 1000;

const parseDays = (value, allowed = [7, 30, 90]) => {
  const n = parseInt(value, 10);
  return allowed.includes(n) ? n : allowed[0];
};

const startOfUtcDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Every UTC day from `since` to today, as 'YYYY-MM-DD'. */
const dayKeys = (since, now = new Date()) => {
  const keys = [];
  for (let t = startOfUtcDay(since).getTime(); t <= now.getTime(); t += DAY_MS) {
    keys.push(new Date(t).toISOString().slice(0, 10));
  }
  return keys;
};

/** [{day, count}] -> counts aligned to `keys` (missing days are 0). */
const fill = (keys, rows) => {
  const by = new Map(rows.map((r) => [r.day || r._id, r.count]));
  return keys.map((k) => by.get(k) || 0);
};

const DAY_EXPR = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: `$${field}`, timezone: 'UTC' } });

const countByDay = (Model, match, field = 'createdAt') =>
  Model.aggregate([
    { $match: match },
    { $group: { _id: DAY_EXPR(field), count: { $sum: 1 } } },
  ]);

/* =========================
   CREATOR INSIGHTS
========================= */

/**
 * The account's reach and engagement over the last `days` days, with
 * the previous period of the same length for comparison.
 */
const creatorInsights = async (userId, days) => {
  const Post = require('../models/Post');
  const Reel = require('../models/Reel');
  const Like = require('../models/like.model');
  const Comment = require('../models/Comment');
  const graph = require('./graph.service');

  const now = new Date();
  const since = startOfUtcDay(new Date(now.getTime() - (days - 1) * DAY_MS));
  const prevSince = new Date(since.getTime() - days * DAY_MS);
  const uid = oid(userId);
  const keys = dayKeys(since, now);

  const [posts, reels] = await Promise.all([
    Post.find({ user: uid, repostOf: null }).select('_id caption media likesCount commentsCount createdAt').lean(),
    Reel.find({ user: uid }).select('_id caption thumbnailUrl likesCount commentsCount viewsCount createdAt').lean(),
  ]);
  const contentIds = [...posts.map((p) => p._id), ...reels.map((r) => r._id)];
  const commentMatch = (from, to) => ({
    $or: [{ post: { $in: posts.map((p) => p._id) } }, { reel: { $in: reels.map((r) => r._id) } }],
    user: { $ne: uid },
    createdAt: { $gte: from, ...(to ? { $lt: to } : {}) },
  });
  const likeMatch = (from, to) => ({
    target: { $in: contentIds },
    user: { $ne: uid },
    createdAt: { $gte: from, ...(to ? { $lt: to } : {}) },
  });
  const viewMatch = (name, from, to) => ({
    owner: uid,
    name,
    at: { $gte: from, ...(to ? { $lt: to } : {}) },
  });

  const [
    likesDaily,
    commentsDaily,
    profileViewsDaily,
    reelViewsDaily,
    followersDaily,
    prevLikes,
    prevComments,
    prevProfileViews,
    prevReelViews,
    prevFollowers,
    unfollows,
    counts,
    topByPeriod,
  ] = await Promise.all([
    countByDay(Like, likeMatch(since)),
    countByDay(Comment, commentMatch(since)),
    countByDay(AnalyticsEvent, viewMatch('profile_view', since), 'at'),
    countByDay(AnalyticsEvent, viewMatch('reel_view', since), 'at'),
    graph.getNewFollowersByDay(uid, since),
    Like.countDocuments(likeMatch(prevSince, since)),
    Comment.countDocuments(commentMatch(prevSince, since)),
    AnalyticsEvent.countDocuments(viewMatch('profile_view', prevSince, since)),
    AnalyticsEvent.countDocuments(viewMatch('reel_view', prevSince, since)),
    graph.getNewFollowersByDay(uid, prevSince).then((rows) =>
      rows.filter((r) => r.day < since.toISOString().slice(0, 10)).reduce((a, r) => a + r.count, 0)
    ),
    AnalyticsEvent.countDocuments(viewMatch('unfollow', since)),
    graph.getCounts(uid),
    // Engagement within the period, per item.
    Like.aggregate([
      { $match: likeMatch(since) },
      { $group: { _id: '$target', likes: { $sum: 1 } } },
      { $sort: { likes: -1 } },
      { $limit: 20 },
    ]),
  ]);

  const series = {
    days: keys,
    likes: fill(keys, likesDaily),
    comments: fill(keys, commentsDaily),
    profileViews: fill(keys, profileViewsDaily),
    reelViews: fill(keys, reelViewsDaily),
    newFollowers: fill(keys, followersDaily),
  };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const totals = {
    likes: sum(series.likes),
    comments: sum(series.comments),
    profileViews: sum(series.profileViews),
    reelViews: sum(series.reelViews),
    newFollowers: sum(series.newFollowers),
    unfollows,
  };
  const previous = {
    likes: prevLikes,
    comments: prevComments,
    profileViews: prevProfileViews,
    reelViews: prevReelViews,
    newFollowers: prevFollowers,
  };

  const byId = new Map();
  for (const p of posts) byId.set(String(p._id), { kind: 'post', item: p });
  for (const r of reels) byId.set(String(r._id), { kind: 'reel', item: r });
  const topContent = topByPeriod
    .map((row) => {
      const hit = byId.get(String(row._id));
      if (!hit) return null;
      const { item, kind } = hit;
      return {
        _id: item._id,
        kind,
        caption: (item.caption || '').slice(0, 120),
        thumbnail: kind === 'reel' ? item.thumbnailUrl || '' : item.media?.variants?.original || '',
        mediaType: kind === 'reel' ? 'video' : item.media?.type || 'text',
        likesInPeriod: row.likes,
        likesCount: item.likesCount || 0,
        commentsCount: item.commentsCount || 0,
        viewsCount: kind === 'reel' ? item.viewsCount || 0 : undefined,
        createdAt: item.createdAt,
      };
    })
    .filter(Boolean)
    .slice(0, 5);

  const engagedTotal = totals.likes + totals.comments;
  return {
    days,
    since,
    followersCount: counts.followersCount,
    postsCount: posts.length,
    reelsCount: reels.length,
    contentInPeriod:
      posts.filter((p) => p.createdAt >= since).length + reels.filter((r) => r.createdAt >= since).length,
    totals,
    previous,
    engagementRate: counts.followersCount
      ? Math.round((engagedTotal / counts.followersCount) * 1000) / 10
      : 0,
    series,
    topContent,
  };
};

/* =========================
   PRODUCT OVERVIEW (ADMIN)
========================= */

const distinctUsers = async (from, to = null) => {
  const [row] = await AnalyticsEvent.aggregate([
    { $match: { user: { $ne: null }, at: { $gte: from, ...(to ? { $lt: to } : {}) } } },
    { $group: { _id: '$user' } },
    { $count: 'n' },
  ]);
  return row?.n || 0;
};

const productOverview = async (days) => {
  const User = require('../models/user.model');
  const Post = require('../models/Post');
  const Reel = require('../models/Reel');
  const Report = require('../models/report.model');
  const now = new Date();
  const since = startOfUtcDay(new Date(now.getTime() - (days - 1) * DAY_MS));
  const keys = dayKeys(since, now);

  const [reportsDaily, reviewedDaily] = await Promise.all([
    countByDay(Report, { createdAt: { $gte: since } }),
    countByDay(Report, { reviewedAt: { $gte: since } }, 'reviewedAt'),
  ]);

  const [dauRows, signups, postsDaily, reelsDaily, events, platforms, dau, wau, mau, screens] =
    await Promise.all([
      AnalyticsEvent.aggregate([
        { $match: { user: { $ne: null }, at: { $gte: since } } },
        { $group: { _id: { day: DAY_EXPR('at'), user: '$user' } } },
        { $group: { _id: '$_id.day', count: { $sum: 1 } } },
      ]),
      countByDay(User, { createdAt: { $gte: since } }),
      countByDay(Post, { createdAt: { $gte: since } }),
      countByDay(Reel, { createdAt: { $gte: since } }),
      AnalyticsEvent.aggregate([
        { $match: { at: { $gte: since } } },
        { $group: { _id: '$name', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      AnalyticsEvent.aggregate([
        { $match: { at: { $gte: since }, platform: { $ne: 'server' } } },
        { $group: { _id: '$platform', users: { $addToSet: '$user' } } },
        { $project: { count: { $size: '$users' } } },
      ]),
      distinctUsers(new Date(now.getTime() - DAY_MS)),
      distinctUsers(new Date(now.getTime() - 7 * DAY_MS)),
      distinctUsers(new Date(now.getTime() - 30 * DAY_MS)),
      AnalyticsEvent.aggregate([
        { $match: { name: 'screen_view', at: { $gte: since } } },
        { $group: { _id: '$props.screen', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
    ]);

  return {
    days,
    since,
    activeUsers: { dau, wau, mau, stickiness: mau ? Math.round((dau / mau) * 1000) / 10 : 0 },
    series: {
      days: keys,
      activeUsers: fill(keys, dauRows),
      signups: fill(keys, signups),
      posts: fill(keys, postsDaily),
      reels: fill(keys, reelsDaily),
      reports: fill(keys, reportsDaily),
      reportsReviewed: fill(keys, reviewedDaily),
    },
    events: events.map((e) => ({ name: e._id, count: e.count })),
    platforms: platforms.map((p) => ({ platform: p._id, users: p.count })),
    topScreens: screens.filter((s) => s._id).map((s) => ({ screen: s._id, views: s.count })),
  };
};

/** Account deletion: events by the person and about them. */
const deleteUserEvents = (userId) =>
  AnalyticsEvent.deleteMany({ $or: [{ user: oid(userId) }, { owner: oid(userId) }] });

module.exports = {
  SERVER_EVENTS,
  CLIENT_EVENTS,
  track,
  recordClientEvents,
  creatorInsights,
  productOverview,
  parseDays,
  dayKeys,
  cleanProps,
  deleteUserEvents,
};
