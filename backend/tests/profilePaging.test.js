/**
 * Profile posts are paged (fix.md item 44): the profile carries the
 * first 24 and a cursor; GET /feed/posts/user/:id?before= returns the rest.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');

let ctx, api, sign;

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
});

after(async () => {
  await ctx.stop();
});

test('profile posts: first page + cursor, then keyset pages with no gaps or repeats', async () => {
  const owner = await User.create({ name: 'pp', username: 'pp_owner', email: 'pp@paging.dev', password: 'password123', isVerified: true });
  const viewer = await User.create({ name: 'pv', username: 'pp_viewer', email: 'pv@paging.dev', password: 'password123', isVerified: true });
  const base = Date.now() - 100000;
  await Post.insertMany(
    Array.from({ length: 30 }, (_, i) => ({ user: owner._id, caption: `p${i}`, createdAt: new Date(base + i * 1000) }))
  );
  const token = sign(viewer.id);

  const profile = (await api('GET', '/api/v1/users/profile/pp_owner', { token })).json.data;
  assert.equal(profile.posts.length, 24);
  assert.equal(profile.postsCount, 30);
  assert.equal(profile.posts[0].caption, 'p29');
  assert.ok(profile.postsNextCursor);

  const page = await api('GET', `/api/v1/feed/posts/user/${owner.id}?limit=24&before=${profile.postsNextCursor}`, { token });
  assert.equal(page.status, 200);
  assert.deepEqual(page.json.data.map((p) => p.caption), ['p5', 'p4', 'p3', 'p2', 'p1', 'p0']);
  assert.equal(page.json.nextCursor, null);

  const small = await api('GET', `/api/v1/feed/posts/user/${owner.id}?limit=10`, { token });
  assert.equal(small.json.data.length, 10);
  assert.ok(small.json.nextCursor);

  // Older clients (no paging params) still get everything.
  assert.equal((await api('GET', `/api/v1/feed/posts/user/${owner.id}`, { token })).json.data.length, 30);
});

test('GET /auth/me carries the first page of posts and the real count', async () => {
  const me = await User.create({ name: 'pm', username: 'pp_me', email: 'pm@paging.dev', password: 'password123', isVerified: true });
  await Post.insertMany(Array.from({ length: 26 }, (_, i) => ({ user: me._id, caption: `m${i}`, createdAt: new Date(Date.now() - (30 - i) * 1000) })));
  const data = (await api('GET', '/api/v1/auth/me', { token: sign(me.id) })).json.data;
  assert.equal(data.posts.length, 24);
  assert.equal(data.postsCount, 26);
  assert.ok(data.postsNextCursor);
});
