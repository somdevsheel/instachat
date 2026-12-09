/**
 * ======================================================
 * EXPLORE: hashtag pages, trending tags, ranked reels
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Reel = require('../src/models/Reel');

// After startTestApp: it opens the Postgres pool for the test database.
let graph;
let ctx, api, sign;
const u = {};
const HOUR = 3600 * 1000;

const mkUser = (name, extra = {}) =>
  User.create({ name, username: name, email: `${name}@explore.dev`, password: 'password123', isVerified: true, ...extra });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  graph = require('../src/services/graph.service');
  for (const name of ['viewer', 'friend', 'stranger', 'muted']) u[name] = await mkUser(`x_${name}`);
  u.private = await mkUser('x_private', { isPrivate: true });
  await graph.toggleFollow(u.viewer.id, u.friend.id);
  await graph.toggleMute(u.viewer.id, u.muted.id);
});

after(async () => {
  await ctx.stop();
});

test('hashtag page: newest first, cursor paged, hidden authors left out, tag normalised', async () => {
  const base = Date.now() - 50 * HOUR;
  for (let i = 0; i < 7; i++) {
    await Post.create({ user: u.stranger._id, caption: `sun ${i}`, hashtags: ['sunset'], createdAt: new Date(base + i * HOUR) });
  }
  await Post.create({ user: u.private._id, caption: 'private sun', hashtags: ['sunset'] });
  await Post.create({ user: u.muted._id, caption: 'muted sun', hashtags: ['sunset'] });
  await Post.create({ user: u.stranger._id, caption: 'other', hashtags: ['beach'] });

  const token = sign(u.viewer.id);
  const first = await api('GET', '/api/v1/feed/tags/%23SunSet?limit=4', { token });
  assert.equal(first.status, 200);
  assert.equal(first.json.tag, 'sunset');
  assert.equal(first.json.postsCount, 9, 'every post with the tag');
  assert.deepEqual(first.json.data.map((p) => p.caption), ['sun 6', 'sun 5', 'sun 4', 'sun 3']);

  const second = await api('GET', `/api/v1/feed/tags/sunset?limit=4&before=${first.json.nextCursor}`, { token });
  assert.deepEqual(second.json.data.map((p) => p.caption), ['sun 2', 'sun 1', 'sun 0']);
  assert.equal(second.json.hasMore, false);
  assert.equal(second.json.postsCount, undefined, 'count only on the first page');

  for (const bad of ['a b', 'x'.repeat(101), 'tag$', '%24where']) {
    const r = await api('GET', `/api/v1/feed/tags/${encodeURIComponent(bad)}`, { token });
    assert.equal(r.status, 400, bad);
  }
});

test('the hashtag query uses the compound index', async () => {
  await Post.init();
  const plan = await Post.find({ hashtags: 'sunset' }).sort({ createdAt: -1, _id: -1 }).limit(5).explain();
  const text = JSON.stringify(plan.queryPlanner.winningPlan);
  assert.match(text, /hashtags_1_createdAt_-1__id_-1/);
  assert.doesNotMatch(text, /"stage":"SORT"/);
});

test('trending takes a limit', async () => {
  const r = await api('GET', '/api/v1/feed/trending?limit=1', { token: sign(u.viewer.id) });
  assert.deepEqual(r.json.data, [{ tag: 'sunset', postsCount: 9 }]);
});

test('Explore reels: ranked reels from people you do not follow', async () => {
  const mk = (user, caption, extra = {}) =>
    Reel.create({ user: user._id, videoKey: `users/${user.id}/reels/${caption}.mp4`, videoUrl: 'x', caption, ...extra });
  await mk(u.friend, 'followed', { likesCount: 50 });
  await mk(u.viewer, 'mine', { likesCount: 50 });
  await mk(u.muted, 'muted', { likesCount: 50 });
  await mk(u.private, 'private', { likesCount: 50 });
  await mk(u.stranger, 'hidden', { likesCount: 50, isActive: false });
  await mk(u.stranger, 'watched', { viewsCount: 400 });
  await mk(u.stranger, 'quiet');

  const token = sign(u.viewer.id);
  const first = await api('GET', '/api/v1/reels/explore?limit=1', { token });
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.data.map((r) => r.caption), ['watched']);
  assert.equal(first.json.data[0].videoKey, undefined);
  assert.equal(first.json.data[0].isLiked, false);

  const second = await api('GET', `/api/v1/reels/explore?limit=5&before=${encodeURIComponent(first.json.nextCursor)}`, { token });
  assert.deepEqual(second.json.data.map((r) => r.caption), ['quiet']);
  assert.equal(second.json.hasMore, false);

  // Still a reel id route below /explore.
  const one = await api('GET', `/api/v1/reels/${first.json.data[0]._id}`, { token });
  assert.equal(one.status, 200);
});
