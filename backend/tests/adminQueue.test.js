/**
 * ======================================================
 * ADMIN: REPORT QUEUE, BULK ACTIONS, CHARTS (fix.md item 43)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Report = require('../src/models/report.model');
const AdminAction = require('../src/models/adminAction.model');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name, extra = {}) =>
  User.create({ name, username: name, email: `${name}@queue.dev`, password: 'password123', isVerified: true, ...extra });

const report = (extra = {}) =>
  Report.create({ reporter: u.q_member._id, targetType: 'user', targetUser: u.q_troll._id, reason: 'spam', ...extra });

before(async () => {
  process.env.MODERATION_STRIKE_LIMIT = '0';
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const [name, extra] of [
    ['q_boss', { role: 'superadmin' }],
    ['q_mod', { role: 'admin' }],
    ['q_mod2', { role: 'admin' }],
    ['q_member', {}],
    ['q_troll', {}],
    ['q_troll2', {}],
  ]) {
    u[name] = await mkUser(name, extra);
    t[name] = sign(u[name].id);
  }
});

after(async () => {
  delete process.env.MODERATION_STRIKE_LIMIT;
  await ctx.stop();
});

test('reports can be assigned, filtered by assignee, and unassigned', async () => {
  const a = await report();
  const b = await report();

  const mine = await api('PUT', `/api/v1/admin/reports/${a.id}/assign`, { token: t.q_mod, body: { assignee: 'me' } });
  assert.equal(mine.status, 200);
  assert.equal(mine.json.data.status, 'reviewing');
  assert.equal(mine.json.data.assignedTo.username, 'q_mod');

  const toOther = await api('PUT', `/api/v1/admin/reports/${b.id}/assign`, {
    token: t.q_mod,
    body: { assignee: u.q_mod2.id },
  });
  assert.equal(toOther.json.data.assignedTo.username, 'q_mod2');
  // Only admins can be assignees.
  const bad = await api('PUT', `/api/v1/admin/reports/${b.id}/assign`, {
    token: t.q_mod,
    body: { assignee: u.q_member.id },
  });
  assert.equal(bad.status, 400);

  const list = async (q) =>
    (await api('GET', `/api/v1/admin/reports?${q}`, { token: t.q_mod })).json.data.map((r) => r._id);
  assert.deepEqual(await list('assignee=me'), [a.id]);
  assert.deepEqual(await list(`assignee=${u.q_mod2.id}`), [b.id]);
  assert.ok(!(await list('assignee=unassigned')).includes(a.id));

  const back = await api('PUT', `/api/v1/admin/reports/${a.id}/assign`, { token: t.q_mod, body: { assignee: null } });
  assert.equal(back.json.data.status, 'pending');
  assert.equal(back.json.data.assignedTo, null);
  assert.ok((await list('assignee=unassigned')).includes(a.id));

  // Closed reports can't be reassigned.
  await api('PUT', `/api/v1/admin/reports/${a.id}/action`, { token: t.q_mod, body: { action: 'dismiss' } });
  assert.equal((await api('PUT', `/api/v1/admin/reports/${a.id}/assign`, { token: t.q_mod, body: { assignee: 'me' } })).status, 400);

  assert.equal(await AdminAction.countDocuments({ action: 'report.assign' }), 3);
  const admins = (await api('GET', '/api/v1/admin/admins', { token: t.q_mod })).json.data.map((x) => x.username);
  assert.deepEqual(admins.sort(), ['q_boss', 'q_mod', 'q_mod2']);
});

test('bulk actions reuse single-item rules and report per-item results', async () => {
  const r1 = await report();
  const r2 = await report();
  const res = await api('POST', '/api/v1/admin/bulk', {
    token: t.q_mod,
    body: { type: 'reports', action: 'dismiss', ids: [r1.id, r2.id, r2.id, 'nope', '64b000000000000000000009'], adminNotes: 'dupes' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.succeeded, 2);
  assert.equal(res.json.data.failed, 2);
  const byId = Object.fromEntries(res.json.data.results.map((x) => [x.id, x]));
  assert.equal(byId.nope.status, 400);
  assert.equal(byId['64b000000000000000000009'].status, 404);
  assert.equal((await Report.findById(r1._id)).status, 'dismissed');
  assert.equal((await Report.findById(r2._id)).adminNotes, 'dupes');

  // Posts: deleted and each one audited.
  const p1 = await Post.create({ user: u.q_troll._id, caption: 'spam 1' });
  const p2 = await Post.create({ user: u.q_troll._id, caption: 'spam 2' });
  const del = await api('POST', '/api/v1/admin/bulk', {
    token: t.q_mod,
    body: { type: 'posts', action: 'delete', ids: [p1.id, p2.id], reason: 'spam wave' },
  });
  assert.equal(del.json.data.succeeded, 2);
  assert.equal(await Post.countDocuments({ _id: { $in: [p1._id, p2._id] } }), 0);
  assert.equal(await AdminAction.countDocuments({ action: 'post.delete', reason: 'spam wave' }), 2);

  // Users: role guards still apply per item.
  const ban = await api('POST', '/api/v1/admin/bulk', {
    token: t.q_mod,
    body: { type: 'users', action: 'ban', ids: [u.q_troll.id, u.q_troll2.id, u.q_mod2.id], reason: 'spam ring' },
  });
  assert.equal(ban.json.data.succeeded, 2);
  assert.equal(ban.json.data.results.find((x) => x.id === u.q_mod2.id).status, 403);
  assert.equal((await User.findById(u.q_troll2._id)).isBanned, true);
  assert.equal((await User.findById(u.q_mod2._id)).isBanned, false);

  // Bad requests.
  for (const body of [
    { type: 'users', action: 'delete', ids: [u.q_troll.id] }, // not offered in bulk
    { type: 'posts', action: 'delete', ids: [] },
    { type: 'posts', action: 'delete', ids: Array.from({ length: 101 }, () => p1.id) },
  ]) {
    assert.equal((await api('POST', '/api/v1/admin/bulk', { token: t.q_mod, body })).status, 400);
  }
  assert.equal((await api('POST', '/api/v1/admin/bulk', { token: t.q_member, body: { type: 'posts', action: 'delete', ids: [p1.id] } })).status, 403);
});

test('overview charts include report volume', async () => {
  const d = (await api('GET', '/api/v1/admin/analytics?days=7', { token: t.q_mod })).json.data;
  assert.equal(d.series.reports.length, 7);
  assert.ok(d.series.reports.at(-1) >= 4);
  assert.ok(d.series.reportsReviewed.at(-1) >= 3);
});
