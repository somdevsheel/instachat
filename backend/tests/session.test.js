/**
 * ======================================================
 * SESSION TESTS: short-lived access tokens + refresh tokens
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Session = require('../src/models/session.model');

let ctx, api;
let n = 0;

const mkUser = async () => {
  n += 1;
  const email = `sess${n}@session.dev`;
  const user = await User.create({
    name: `sess${n}`,
    username: `sess${n}`,
    email,
    password: 'password123',
    isVerified: true,
  });
  return { user, email };
};

const login = (email, mode) =>
  api('POST', '/api/v1/auth/login', {
    body: { email, password: 'password123' },
    headers: mode ? { 'X-Auth-Mode': mode } : {},
  });

const refresh = (refreshToken) => api('POST', '/api/v1/auth/refresh', { body: { refreshToken } });
const me = (token) => api('GET', '/api/v1/auth/me', { token });

before(async () => {
  ctx = await startTestApp();
  ({ api } = ctx);
});

after(async () => {
  await ctx.stop();
});

test('without X-Auth-Mode, login still returns one long-lived token (older apps)', async () => {
  const { email } = await mkUser();
  const r = await login(email);
  assert.equal(r.status, 200);
  assert.equal(r.json.refreshToken, undefined);
  const claims = jwt.decode(r.json.token);
  assert.equal(claims.sid, undefined);
  assert.ok(claims.exp - claims.iat >= 7 * 24 * 3600, 'long-lived');
});

test('refresh mode: short access token + refresh token that rotates', async () => {
  const { email } = await mkUser();
  const r = await login(email, 'refresh');
  assert.equal(r.status, 200);
  assert.ok(r.json.refreshToken);
  assert.ok(r.json.accessTokenExpiresIn <= 15 * 60);
  assert.ok(jwt.decode(r.json.token).sid);
  assert.equal((await me(r.json.token)).status, 200);

  const r2 = await refresh(r.json.refreshToken);
  assert.equal(r2.status, 200);
  assert.ok(r2.json.token);
  assert.ok(r2.json.refreshToken);
  assert.notEqual(r2.json.refreshToken, r.json.refreshToken, 'rotated');
  assert.equal((await me(r2.json.token)).status, 200);

  const r3 = await refresh(r2.json.refreshToken);
  assert.equal(r3.status, 200, 'new refresh token works');
});

test('an expired access token says TOKEN_EXPIRED (refresh), not SESSION_INVALID', async () => {
  const { user } = await mkUser();
  const expired = jwt.sign(
    { id: user.id, tv: 0, sid: '0123456789abcdef01234567', exp: Math.floor(Date.now() / 1000) - 10 },
    process.env.JWT_SECRET
  );
  const r = await me(expired);
  assert.equal(r.status, 401);
  assert.equal(r.json.code, 'TOKEN_EXPIRED');

  const legacyExpired = jwt.sign(
    { id: user.id, tv: 0, exp: Math.floor(Date.now() / 1000) - 10 },
    process.env.JWT_SECRET
  );
  assert.equal((await me(legacyExpired)).json.code, 'SESSION_INVALID', 'legacy tokens: log in again');
});

test('two refreshes racing with the same token both succeed, with the same new token', async () => {
  const { email } = await mkUser();
  const { refreshToken } = (await login(email, 'refresh')).json;

  const [a, b] = await Promise.all([refresh(refreshToken), refresh(refreshToken)]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(a.json.refreshToken, b.json.refreshToken);
  assert.equal((await refresh(a.json.refreshToken)).status, 200, 'session still alive');
});

test('reusing a rotated-away refresh token after the grace window ends the session', async () => {
  const { user, email } = await mkUser();
  const first = (await login(email, 'refresh')).json.refreshToken;
  const second = (await refresh(first)).json.refreshToken;

  // Pretend the rotation happened a minute ago.
  await Session.updateOne({ user: user._id }, { $set: { rotatedAt: new Date(Date.now() - 60000) } });

  const replay = await refresh(first);
  assert.equal(replay.status, 401);
  assert.equal(replay.json.code, 'SESSION_INVALID');
  assert.equal((await refresh(second)).status, 401, 'the legitimate holder is logged out too');
});

test('logout ends the session; other devices keep theirs', async () => {
  const { email } = await mkUser();
  const phone = (await login(email, 'refresh')).json;
  const laptop = (await login(email, 'refresh')).json;

  assert.equal((await api('POST', '/api/v1/auth/logout', { token: phone.token })).status, 200);
  assert.equal((await refresh(phone.refreshToken)).status, 401);
  assert.equal((await refresh(laptop.refreshToken)).status, 200);
});

test('logout-all and password change end every session', async () => {
  const { user, email } = await mkUser();
  const a = (await login(email, 'refresh')).json;
  const b = (await login(email, 'refresh')).json;
  assert.equal((await api('POST', '/api/v1/auth/logout-all', { token: a.token })).status, 200);
  assert.equal((await refresh(a.refreshToken)).status, 401);
  assert.equal((await refresh(b.refreshToken)).status, 401);

  const c = (await login(email, 'refresh')).json;
  // Session created a minute before the password change (raw driver:
  // Mongoose treats the createdAt timestamp as immutable).
  await Session.collection.updateMany({ user: user._id }, { $set: { createdAt: new Date(Date.now() - 60000) } });
  const doc = await User.findById(user._id).select('+password');
  doc.password = 'another-password-789';
  await doc.save();
  assert.equal((await refresh(c.refreshToken)).status, 401);
});

test('banned users cannot refresh', async () => {
  const { user, email } = await mkUser();
  const { refreshToken } = (await login(email, 'refresh')).json;
  await User.updateOne({ _id: user._id }, { isBanned: true });
  const r = await refresh(refreshToken);
  assert.equal(r.status, 403);
  assert.equal(await Session.countDocuments({ user: user._id }), 0, 'session removed');
});

test('garbage refresh tokens are rejected', async () => {
  assert.equal((await refresh('not-a-real-token')).status, 401);
  assert.equal((await refresh({ $ne: null })).status, 401);
  assert.equal((await api('POST', '/api/v1/auth/refresh', { body: {} })).status, 401);
});

test('cookie mode (web): refresh token only in an httpOnly cookie', async () => {
  const { email } = await mkUser();
  const r = await login(email, 'cookie');
  assert.equal(r.status, 200);
  assert.equal(r.json.refreshToken, undefined, 'not readable by page scripts');

  const setCookie = r.headers.get('set-cookie');
  assert.match(setCookie, /^rt=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Path=\/api\/v1\/auth/);

  const cookie = setCookie.split(';')[0];
  const r2 = await api('POST', '/api/v1/auth/refresh', { headers: { Cookie: cookie } });
  assert.equal(r2.status, 200);
  assert.ok(r2.json.token);
  assert.equal(r2.json.refreshToken, undefined);
  const rotated = r2.headers.get('set-cookie').split(';')[0];
  assert.notEqual(rotated, cookie);

  const out = await api('POST', '/api/v1/auth/logout', { token: r2.json.token, headers: { Cookie: rotated } });
  assert.match(out.headers.get('set-cookie'), /rt=;/, 'cookie cleared on logout');
  assert.equal((await api('POST', '/api/v1/auth/refresh', { headers: { Cookie: rotated } })).status, 401);
});

test('admin panel and web app keep separate refresh cookies', async () => {
  const { email } = await mkUser();
  const web = await login(email, 'cookie');
  const admin = await api('POST', '/api/v1/auth/login', {
    body: { email, password: 'password123' },
    headers: { 'X-Auth-Mode': 'cookie', 'X-Auth-Client': 'admin' },
  });
  assert.match(web.headers.get('set-cookie'), /^rt=/);
  assert.match(admin.headers.get('set-cookie'), /^rt_admin=/);

  const adminCookie = admin.headers.get('set-cookie').split(';')[0];
  const r = await api('POST', '/api/v1/auth/refresh', {
    headers: { Cookie: adminCookie, 'X-Auth-Client': 'admin' },
  });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /^rt_admin=/);
});
