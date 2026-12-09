/**
 * ======================================================
 * NOTIFICATION SETTINGS + GROUPING (fix.md item 35)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Notification = require('../src/models/notification.model');

let ctx, api, sign;
const u = {};
const t = {};
let post;

const mkUser = (name) =>
  User.create({ name, username: name, email: `${name}@notif.dev`, password: 'password123', isVerified: true });

const list = async (who, q = '') => (await api('GET', `/api/v1/notifications${q}`, { token: t[who] })).json.data;
const unread = async (who) =>
  (await api('GET', '/api/v1/notifications/unread-count', { token: t[who] })).json.data.count;

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['ann', 'bob', 'cy', 'dee', 'eve']) {
    u[name] = await mkUser(`n_${name}`);
    t[name] = sign(u[name].id);
  }
  post = await Post.create({ user: u.ann._id, caption: 'hello' });
});

after(async () => {
  await ctx.stop();
});

test('likes on the same post fold into one item', async () => {
  for (const who of ['bob', 'cy', 'dee']) {
    const r = await api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: t[who] });
    assert.equal(r.status, 200);
  }
  await api('POST', `/api/v1/users/follow/${u.ann.id}`, { token: t.bob });

  const items = await list('ann');
  const likes = items.filter((n) => n.type === 'like');
  assert.equal(likes.length, 1);
  assert.equal(likes[0].actorCount, 3);
  assert.equal(likes[0].ids.length, 3);
  assert.equal(likes[0].actors[0].username, 'n_dee', 'newest first');
  assert.equal(likes[0].read, false);
  assert.equal(items.filter((n) => n.type === 'follow').length, 1);

  // Ungrouped on request.
  assert.equal((await list('ann', '?grouped=false')).filter((n) => n.type === 'like').length, 3);

  // Marking the group read marks all three.
  assert.equal(await unread('ann'), 4);
  const r = await api('PUT', '/api/v1/notifications/read', { token: t.ann, body: { ids: likes[0].ids } });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.updated, 3);
  assert.equal(await unread('ann'), 1);

  // Only your own.
  const other = await api('PUT', '/api/v1/notifications/read', { token: t.bob, body: { ids: likes[0].ids } });
  assert.equal(other.json.data.updated, 0);
  assert.equal((await api('PUT', '/api/v1/notifications/read', { token: t.ann, body: { ids: ['x'] } })).status, 400);
});

test('settings: defaults on, partial updates, validation', async () => {
  const get = await api('GET', '/api/v1/notifications/settings', { token: t.ann });
  assert.equal(get.status, 200);
  assert.deepEqual(get.json.data.likes, { inApp: true, push: true });
  assert.deepEqual(Object.keys(get.json.data).sort(), ['comments', 'community', 'follows', 'likes', 'mentions', 'messages', 'reposts']);

  const upd = await api('PATCH', '/api/v1/notifications/settings', {
    token: t.ann,
    body: { likes: { inApp: false }, messages: { push: false } },
  });
  assert.equal(upd.status, 200);
  assert.deepEqual(upd.json.data.likes, { inApp: false, push: true });
  assert.deepEqual(upd.json.data.messages, { inApp: true, push: false });
  assert.deepEqual(upd.json.data.comments, { inApp: true, push: true });

  assert.equal((await api('PATCH', '/api/v1/notifications/settings', { token: t.ann, body: { nope: {} } })).status, 400);
  assert.equal(
    (await api('PATCH', '/api/v1/notifications/settings', { token: t.ann, body: { likes: { push: 'no' } } })).status,
    400
  );
});

test('turning a kind off in the app stops new ones being listed', async () => {
  const before = await Notification.countDocuments({ recipient: u.ann._id, type: 'like' });
  await api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: t.eve });
  assert.equal(await Notification.countDocuments({ recipient: u.ann._id, type: 'like' }), before);

  // Other kinds still arrive.
  await api('POST', `/api/v1/users/follow/${u.ann.id}`, { token: t.eve });
  assert.equal(await Notification.countDocuments({ recipient: u.ann._id, type: 'follow' }), 2);
});
