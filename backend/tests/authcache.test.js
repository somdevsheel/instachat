/**
 * ======================================================
 * AUTH CACHE TESTS
 * ======================================================
 * The authenticated user is cached in Redis. These check that, with
 * the cache warm, security-relevant changes still apply on the very
 * next request, whichever way the write is made.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');

let ctx, api, sign, redis;
let n = 0;

const mkUser = (extra = {}) => {
  n += 1;
  return User.create({
    name: `cache${n}`,
    username: `cache${n}`,
    email: `cache${n}@authcache.dev`,
    password: 'password123',
    isVerified: true,
    ...extra,
  });
};

// Any authenticated endpoint will do.
const me = (token) => api('GET', '/api/v1/notifications/unread-count', { token });

/** Create a user, make one request so their entry is cached. */
const warmUser = async (extra) => {
  const user = await mkUser(extra);
  const token = sign(user.id);
  assert.equal((await me(token)).status, 200);
  assert.ok(await redis.get(`auth_user:${user.id}`), 'cache entry written');
  return { user, token };
};

before(async () => {
  ctx = await startTestApp();
  ({ api, sign, redis } = ctx);
});

after(async () => {
  await ctx.stop();
});

test('cached requests are served without the password hash in the cache', async () => {
  const { user } = await warmUser();
  const cached = JSON.parse(await redis.get(`auth_user:${user.id}`));
  assert.equal(cached.password, undefined);
  assert.equal(cached.username, user.username);
});

test('ban via updateOne applies immediately', async () => {
  const { user, token } = await warmUser();
  await User.updateOne({ _id: user._id }, { $set: { isBanned: true } });
  assert.equal((await me(token)).status, 403);
});

test('ban via findByIdAndUpdate applies immediately', async () => {
  const { user, token } = await warmUser();
  await User.findByIdAndUpdate(user._id, { isBanned: true });
  assert.equal((await me(token)).status, 403);
});

test('suspension via doc.save() applies immediately', async () => {
  const { user, token } = await warmUser();
  const doc = await User.findById(user._id);
  doc.isSuspended = true;
  doc.suspendedUntil = new Date(Date.now() + 3600000);
  await doc.save();
  assert.equal((await me(token)).status, 403);
});

test('updateMany without an _id filter still invalidates every match', async () => {
  const a = await warmUser({ location: 'bulk-ban-town' });
  const b = await warmUser({ location: 'bulk-ban-town' });
  await User.updateMany({ location: 'bulk-ban-town' }, { $set: { isBanned: true } });
  assert.equal((await me(a.token)).status, 403);
  assert.equal((await me(b.token)).status, 403);
});

test('"log out everywhere" (tokenVersion bump) applies immediately', async () => {
  const { user, token } = await warmUser();
  await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
  assert.equal((await me(token)).status, 401);
});

test('password change invalidates older tokens immediately', async () => {
  const { user } = await warmUser();
  // A session from a minute ago (tokens issued within the last second
  // before a change are deliberately still accepted).
  const token = sign(user.id, { iat: Math.floor(Date.now() / 1000) - 60 });
  assert.equal((await me(token)).status, 200);
  const doc = await User.findById(user._id).select('+password');
  doc.password = 'a-new-password-456';
  await doc.save();
  assert.equal((await me(token)).status, 401);
});

test('deleted users are rejected immediately', async () => {
  const { user, token } = await warmUser();
  await User.deleteOne({ _id: user._id });
  assert.equal((await me(token)).status, 401);
});

test('writes to fields that are not cached leave the entry alone', async () => {
  const { user } = await warmUser();
  await User.updateOne({ _id: user._id }, { $set: { bio: 'hello' } });
  assert.ok(await redis.get(`auth_user:${user.id}`));
});

test('privacy toggles are seen by the next request', async () => {
  const { user, token } = await warmUser();
  await api('PATCH', '/api/v1/users/privacy', { token, body: { isPrivate: true } });
  const cachedAfter = await redis.get(`auth_user:${user.id}`);
  // Either dropped, or re-cached with the new value by a later request.
  assert.ok(!cachedAfter || JSON.parse(cachedAfter).isPrivate === true);
  assert.equal((await User.findById(user._id).lean()).isPrivate, true);
});
