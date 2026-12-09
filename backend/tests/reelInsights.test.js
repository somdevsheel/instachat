/**
 * ======================================================
 * REEL INSIGHTS + ABOUT THIS ACCOUNT (fix.md item 39)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Reel = require('../src/models/Reel');

let ctx, api, sign;
const u = {};
const t = {};
let reel;

const mkUser = (name) =>
  User.create({ name, username: name, email: `${name}@ins.dev`, password: 'password123', isVerified: true });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['ann', 'bob', 'cy']) {
    u[name] = await mkUser(`i_${name}`);
    t[name] = sign(u[name].id);
  }
  reel = await Reel.create({ user: u.ann._id, videoKey: 'k', videoUrl: 'x', viewsCount: 10 });
  await api('PUT', `/api/v1/reels/${reel.id}/like`, { token: t.bob });
  await api('PUT', `/api/v1/reels/${reel.id}/save`, { token: t.bob });
  await api('POST', `/api/v1/reels/${reel.id}/repost`, { token: t.cy });
});

after(async () => {
  await ctx.stop();
});

test('the owner sees insights; nobody else does', async () => {
  const r = await api('GET', `/api/v1/reels/${reel.id}/insights`, { token: t.ann });
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.views, 10);
  assert.equal(d.likes, 1);
  assert.equal(d.saves, 1);
  assert.equal(d.reposts, 1);
  assert.equal(d.shares, 0);
  assert.ok(Math.abs(d.engagementRate - 0.3) < 1e-9);

  assert.equal((await api('GET', `/api/v1/reels/${reel.id}/insights`, { token: t.bob })).status, 404);
  assert.equal((await api('GET', '/api/v1/reels/nope/insights', { token: t.ann })).status, 404);
});

test('about this account: join date, hidden when blocked', async () => {
  const r = await api('GET', `/api/v1/users/about/${u.ann.username}`, { token: t.bob });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.username, 'i_ann');
  assert.ok(r.json.data.joinedAt);
  assert.equal(r.json.data.email, undefined);

  await api('POST', `/api/v1/users/block/${u.bob.id}`, { token: t.ann });
  assert.equal((await api('GET', `/api/v1/users/about/${u.ann.username}`, { token: t.bob })).status, 404);
  assert.equal((await api('GET', '/api/v1/users/about/nobody_here', { token: t.bob })).status, 404);
});
