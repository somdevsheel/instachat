/**
 * ======================================================
 * RANKED FEEDS ("For You" and Explore)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
// Loaded after startTestApp: they open the Postgres pool, which must use
// the throwaway test database.
let graph, ranking;

const HOUR = 3600 * 1000;
let ctx, api, sign;
const u = {};

const mkUser = (name, extra = {}) =>
  User.create({ name, username: name, email: `${name}@rank.dev`, password: 'password123', isVerified: true, ...extra });

const media = (i) => ({ type: 'image', originalKey: `k${i}`, variants: { original: `u${i}` } });
let n = 0;
const mkPost = (user, { hoursAgo = 1, likes = 0, comments = 0, caption, withMedia = true, ...extra } = {}) => {
  n += 1;
  return Post.create({
    user: user._id,
    caption: caption || `p${n}`,
    ...(withMedia ? { media: media(n) } : {}),
    likesCount: likes,
    commentsCount: comments,
    createdAt: new Date(Date.now() - hoursAgo * HOUR),
    ...extra,
  });
};

/** Every page of a feed, following nextCursor. */
const allPages = async (path, token, limit = 10) => {
  const pages = [];
  let before = null;
  for (let i = 0; i < 50; i++) {
    const qs = new URLSearchParams({ limit: String(limit), ...(before ? { before } : {}) });
    const r = await api('GET', `${path}${path.includes('?') ? '&' : '?'}${qs}`, { token });
    assert.equal(r.status, 200);
    pages.push(r.json.data);
    assert.equal(r.json.hasMore, r.json.nextCursor !== null);
    if (!r.json.hasMore) return pages;
    before = r.json.nextCursor;
  }
  throw new Error('feed never ended');
};

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  graph = require('../src/services/graph.service');
  ranking = require('../src/services/ranking.service');
  for (const name of ['viewer', 'friend', 'friend2', 'stranger', 'stranger2', 'blocked', 'muted', 'banned']) {
    u[name] = await mkUser(`r_${name}`, name === 'banned' ? { isBanned: true } : {});
  }
  u.private = await mkUser('r_private', { isPrivate: true });
  await graph.toggleFollow(u.viewer.id, u.friend.id);
  await graph.toggleFollow(u.viewer.id, u.friend2.id);
  await graph.toggleBlock(u.viewer.id, u.blocked.id);
  await graph.toggleMute(u.viewer.id, u.muted.id);
});

after(async () => {
  await ctx.stop();
});

/* ---------------- pure steps ---------------- */

test('score: engagement counts, but age wears it down', () => {
  const now = Date.now();
  const at = (h) => new Date(now - h * HOUR);
  const fresh = ranking.score({ createdAt: at(1) }, now);
  const busy = ranking.score({ createdAt: at(10), likesCount: 20 }, now);
  const oldBusy = ranking.score({ createdAt: at(24 * 6), likesCount: 20 }, now);
  assert.ok(busy > fresh, 'a well-liked post from this morning beats a quiet new one');
  assert.ok(fresh > oldBusy, 'but not a week later');
  assert.ok(
    ranking.score({ createdAt: at(5), commentsCount: 1 }, now) > ranking.score({ createdAt: at(5), likesCount: 1 }, now),
    'comments weigh more than likes'
  );
});

test('interleave mixes 2:1 and keeps going when one list runs out', () => {
  const out = ranking.interleave({ followed: ['f1', 'f2', 'f3', 'f4'], discovery: ['d1', 'd2', 'd3', 'd4'] });
  assert.deepEqual(out, ['f1', 'f2', 'd1', 'f3', 'f4', 'd2', 'd3', 'd4']);
  assert.deepEqual(ranking.interleave({ followed: [], discovery: ['d1', 'd2'] }), ['d1', 'd2']);
});

test('spreadAuthors: at most 2 per author in any 10 in a row, order otherwise kept', () => {
  const posts = [...'aaaaabcd'].map((a, i) => ({ user: a, i }));
  const out = ranking.spreadAuthors(posts);
  assert.equal(out.length, posts.length);
  assert.deepEqual(out.slice(0, 5).map((p) => p.user), ['a', 'a', 'b', 'c', 'd']);
  // Only 'a' is left: it goes in rather than being dropped.
  assert.deepEqual(out.slice(5).map((p) => p.user), ['a', 'a', 'a']);
});

test('rank cursors: round trip, and junk is rejected', () => {
  const c = ranking.encodeRankCursor('0123456789abcdef', 20);
  assert.deepEqual(ranking.decodeRankCursor(c), { sessionId: '0123456789abcdef', offset: 20 });
  for (const bad of ['r1.!!', 'r1.' + Buffer.from('{"s":"x","o":1}').toString('base64url'), '123_abc', null]) {
    assert.equal(ranking.decodeRankCursor(bad), null, String(bad));
  }
});

/* ---------------- the feed ---------------- */

test('For You ranks by engagement and recency, and mixes in people you do not follow', async () => {
  await Post.deleteMany({});
  await mkPost(u.friend, { hoursAgo: 1, caption: 'quiet new' });
  await mkPost(u.friend2, { hoursAgo: 10, likes: 20, caption: 'popular' });
  await mkPost(u.stranger, { hoursAgo: 2, likes: 5, caption: 'from a stranger' });

  const r = await api('GET', '/api/v1/feed', { token: sign(u.viewer.id) });
  const captions = r.json.data.map((p) => p.caption);
  assert.deepEqual(captions, ['popular', 'quiet new', 'from a stranger']);
  assert.ok(r.json.data.every((p) => p.likes === undefined && typeof p.isLiked === 'boolean'));

  // The Following tab stays plain newest-first.
  const following = await api('GET', '/api/v1/feed?filter=following', { token: sign(u.viewer.id) });
  assert.deepEqual(following.json.data.map((p) => p.caption), ['quiet new', 'popular']);

  // App builds that page with ?page= keep the newest-first feed.
  const legacy = await api('GET', '/api/v1/feed?page=1', { token: sign(u.viewer.id) });
  assert.deepEqual(legacy.json.data.map((p) => p.caption), ['quiet new', 'from a stranger', 'popular']);
});

test('For You leaves out blocked, muted, banned, private-not-followed accounts and strangers\' reposts', async () => {
  await Post.deleteMany({});
  const visible = await mkPost(u.stranger, { caption: 'ok' });
  for (const who of ['blocked', 'muted', 'banned', 'private']) await mkPost(u[who], { caption: who, likes: 50 });
  await mkPost(u.stranger2, { caption: 'stranger repost', repostOf: visible._id, repostOfModel: 'Post', likes: 50 });

  const pages = await allPages('/api/v1/feed', sign(u.viewer.id));
  assert.deepEqual(pages.flat().map((p) => p.caption), ['ok']);
});

test('paging: every post exactly once, ranked first, then older posts newest-first', async () => {
  await Post.deleteMany({});
  const recent = [];
  for (let i = 0; i < 23; i++) {
    const author = [u.friend, u.friend2, u.stranger, u.stranger2][i % 4];
    recent.push(await mkPost(author, { hoursAgo: 1 + i, likes: (i * 7) % 11 }));
  }
  const old = [];
  for (let i = 0; i < 6; i++) old.push(await mkPost(u.friend, { hoursAgo: 24 * (8 + i) }));

  const token = sign(u.viewer.id);
  const first = await api('GET', '/api/v1/feed?limit=10', { token });
  assert.match(first.json.nextCursor, /^r1\./);
  // A post made mid-scroll doesn't reshuffle the session.
  await mkPost(u.friend, { hoursAgo: 0, likes: 99, caption: 'mid-scroll' });

  const rest = [];
  let before = first.json.nextCursor;
  while (before) {
    const r = await api('GET', `/api/v1/feed?limit=10&before=${encodeURIComponent(before)}`, { token });
    rest.push(...r.json.data);
    before = r.json.nextCursor;
  }
  const ids = [...first.json.data, ...rest].map((p) => p._id);
  assert.equal(new Set(ids).size, ids.length, 'no repeats');
  assert.deepEqual(new Set(ids), new Set([...recent, ...old].map((p) => p.id)), 'nothing missing');
  assert.deepEqual(
    ids.slice(-6),
    old.map((p) => p.id),
    'the week-old posts come last, newest first'
  );
});

test('Explore: ranked media posts from people you do not follow', async () => {
  await Post.deleteMany({});
  await mkPost(u.friend, { caption: 'followed', likes: 30 });
  await mkPost(u.viewer, { caption: 'mine', likes: 30 });
  await mkPost(u.stranger, { caption: 'text only', likes: 30, withMedia: false });
  await mkPost(u.muted, { caption: 'muted', likes: 30 });
  await mkPost(u.stranger, { caption: 'meh', likes: 0 });
  await mkPost(u.stranger2, { caption: 'great', likes: 40 });

  const token = sign(u.viewer.id);
  const pages = await allPages('/api/v1/feed/explore', token, 1);
  assert.deepEqual(pages.flat().map((p) => p.caption), ['great', 'meh']);
  assert.equal(pages.length, 2);
});

test('a ranked session is per user: someone else\'s cursor gets their own ranking', async () => {
  await Post.deleteMany({});
  for (let i = 0; i < 4; i++) await mkPost(u.stranger, { hoursAgo: i + 1 });
  const mine = await api('GET', '/api/v1/feed/explore?limit=2', { token: sign(u.viewer.id) });
  const other = await api('GET', `/api/v1/feed/explore?limit=2&before=${encodeURIComponent(mine.json.nextCursor)}`, {
    token: sign(u.friend.id),
  });
  assert.equal(other.status, 200);
  assert.equal(other.json.data.length, 2);
});
