/**
 * ======================================================
 * CONTENT MODERATION (fix.md item 40)
 * ======================================================
 * Word filter on comments, strikes with automatic bans, device blocks
 * for banned accounts, and the (stubbed) Rekognition upload scan.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, wait } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Report = require('../src/models/report.model');
const BlockedDevice = require('../src/models/blockedDevice.model');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name, extra = {}) =>
  User.create({
    name,
    username: name,
    email: `${name}@moderation.dev`,
    password: 'password123',
    isVerified: true,
    ...extra,
  });

const login = (who, deviceId) =>
  api('POST', '/api/v1/auth/login', {
    body: { email: `${who}@moderation.dev`, password: 'password123' },
    headers: { 'X-Auth-Mode': 'refresh', ...(deviceId ? { 'X-Device-Id': deviceId } : {}) },
  });

before(async () => {
  process.env.MODERATION_STRIKE_LIMIT = '2';
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['m_admin', 'm_ann', 'm_bob', 'm_cy', 'm_dee', 'm_eve']) {
    u[name] = await mkUser(name, name === 'm_admin' ? { role: 'admin' } : {});
    t[name] = sign(u[name].id);
  }
});

after(async () => {
  delete process.env.MODERATION_STRIKE_LIMIT;
  delete process.env.MODERATION_SCAN;
  delete process.env.MODERATION_AUTO_REMOVE_CONFIDENCE;
  await ctx.stop();
});

test('word filter masks abusive words, leaves clean text alone', () => {
  const { filterText } = require('../src/utils/wordFilter');
  assert.deepEqual(filterText('what a B1TCH!!').text, 'what a B****!!');
  assert.equal(filterText('shitty').flagged, true);
  assert.equal(filterText('Scunthorpe is a classic town').flagged, false);

  process.env.MODERATION_BLOCKED_WORDS = 'meanie, dork';
  assert.equal(filterText('you dorks').text, 'you d****');
  process.env.MODERATION_WORD_FILTER = 'off';
  assert.equal(filterText('you dork').text, 'you dork');
  delete process.env.MODERATION_WORD_FILTER;
  delete process.env.MODERATION_BLOCKED_WORDS;
});

test('comments are stored with abusive words masked', async () => {
  const post = await Post.create({ user: u.m_ann._id, caption: 'hello' });
  const r = await api('POST', `/api/v1/feed/posts/${post.id}/comments`, {
    token: t.m_bob,
    body: { text: 'nice one, you shit' },
  });
  assert.equal(r.status, 201);
  const list = (await api('GET', `/api/v1/feed/posts/${post.id}/comments`, { token: t.m_ann })).json.data;
  const texts = (list.comments || list).map((c) => c.content || c.text);
  assert.ok(texts.includes('nice one, you s***'), JSON.stringify(texts));
});

test('banning blocks the account’s devices; unbanning lifts it', async () => {
  const device = 'device-bob-0001';
  assert.equal((await login('m_bob', device)).status, 200);
  const session = await require('../src/models/session.model').findOne({ user: u.m_bob._id });
  assert.equal(session.deviceId, device);

  const ban = await api('PUT', `/api/v1/admin/users/${u.m_bob.id}/ban`, {
    token: t.m_admin,
    body: { reason: 'abuse' },
  });
  assert.equal(ban.status, 200);
  assert.ok(await BlockedDevice.exists({ deviceId: device }));

  // Another account on the same device: refused, as is sign-up.
  const other = await login('m_cy', device);
  assert.equal(other.status, 403);
  assert.equal(other.json.code, 'DEVICE_BLOCKED');
  const signup = await api('POST', '/api/v1/auth/register/request-otp', {
    body: { email: 'fresh@moderation.dev' },
    headers: { 'X-Device-Id': device },
  });
  assert.equal(signup.status, 403);
  // A different device is fine; a malformed id is ignored.
  assert.equal((await login('m_cy', 'device-cy-00001')).status, 200);
  assert.equal((await login('m_cy', 'x')).status, 200);

  assert.equal((await api('PUT', `/api/v1/admin/users/${u.m_bob.id}/unban`, { token: t.m_admin })).status, 200);
  assert.equal(await BlockedDevice.countDocuments({ user: u.m_bob._id }), 0);
  assert.equal((await login('m_cy', device)).status, 200);
});

test('confirmed reports add strikes; the limit bans automatically', async () => {
  assert.equal((await login('m_dee', 'device-dee-0001')).status, 200);
  const report = () =>
    Report.create({ reporter: u.m_ann._id, targetType: 'user', targetUser: u.m_dee._id, reason: 'harassment' });

  const first = await report();
  let r = await api('PUT', `/api/v1/admin/reports/${first.id}/action`, {
    token: t.m_admin,
    body: { action: 'warn_user' },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.strikes, 1);
  assert.equal(r.json.autoBanned, false);

  // Acting again on the same (now resolved) report adds nothing.
  r = await api('PUT', `/api/v1/admin/reports/${first.id}/action`, {
    token: t.m_admin,
    body: { action: 'warn_user' },
  });
  assert.equal(r.json.strikes, undefined);

  // Dismissals don't count.
  await api('PUT', `/api/v1/admin/reports/${(await report()).id}/action`, {
    token: t.m_admin,
    body: { action: 'dismiss' },
  });
  assert.equal((await User.findById(u.m_dee._id)).moderationStrikes, 1);

  r = await api('PUT', `/api/v1/admin/reports/${(await report()).id}/action`, {
    token: t.m_admin,
    body: { action: 'warn_user' },
  });
  assert.equal(r.json.strikes, 2);
  assert.equal(r.json.autoBanned, true);
  const dee = await User.findById(u.m_dee._id);
  assert.equal(dee.isBanned, true);
  assert.ok(await BlockedDevice.exists({ deviceId: 'device-dee-0001' }));
  assert.equal((await login('m_dee', 'device-other-01')).status, 403);
});

test('upload scan reports flagged images and can take them down', async () => {
  const moderation = require('../src/services/moderation.service');
  process.env.MODERATION_SCAN = 'rekognition';
  const scanned = [];
  moderation.setDetector(async (key) => {
    scanned.push(key);
    if (key.includes('beach')) return [{ name: 'Swimwear or Underwear', parent: '', confidence: 99 }];
    if (key.includes('gore')) return [{ name: 'Graphic Violence', parent: 'Violence', confidence: 97 }];
    if (key.includes('nsfw')) return [{ name: 'Explicit Nudity', parent: '', confidence: 99.5 }];
    return [];
  });

  const createPost = (name) =>
    api('POST', '/api/v1/feed/posts', {
      token: t.m_eve,
      body: { media: { type: 'image', originalKey: `users/${u.m_eve.id}/images/${name}.jpg` } },
    });

  // Clean and mild images: no report.
  const clean = await createPost('cat');
  const beach = await createPost('beach');
  assert.equal(clean.status, 201);
  assert.equal(beach.status, 201);

  // Flagged, below the takedown threshold: reported for review, kept.
  const gore = await createPost('gore');
  await wait(300);
  const goreReport = await Report.findOne({ targetPost: gore.json.data._id }).lean();
  assert.equal(goreReport.source, 'auto');
  assert.equal(goreReport.reason, 'violence');
  assert.equal(goreReport.status, 'pending');
  assert.equal(goreReport.reporter, undefined);
  assert.ok(await Post.exists({ _id: gore.json.data._id }));
  assert.equal(await Report.countDocuments({ targetPost: { $in: [clean.json.data._id, beach.json.data._id] } }), 0);
  assert.equal(scanned.length, 3);

  // The admin queue can filter automatic reports.
  const queue = await api('GET', '/api/v1/admin/reports?source=auto', { token: t.m_admin });
  assert.ok(queue.json.data.every((x) => x.source === 'auto'));
  assert.ok(queue.json.data.some((x) => x._id === String(goreReport._id)));

  // Above MODERATION_AUTO_REMOVE_CONFIDENCE: removed at once, with a strike.
  process.env.MODERATION_AUTO_REMOVE_CONFIDENCE = '98';
  const nsfw = await createPost('nsfw');
  // The takedown deletes S3 objects too (failing fast-ish in tests).
  for (let i = 0; i < 100 && !(await User.findById(u.m_eve._id)).moderationStrikes; i += 1) {
    await wait(100);
  }
  const nsfwReport = await Report.findOne({ targetPost: nsfw.json.data._id }).lean();
  assert.equal(nsfwReport.actionTaken, 'content_removed');
  assert.equal(await Post.exists({ _id: nsfw.json.data._id }), null);
  assert.equal((await User.findById(u.m_eve._id)).moderationStrikes, 1);

  // Off by default: nothing is scanned.
  delete process.env.MODERATION_SCAN;
  await createPost('nsfw2');
  await wait(100);
  assert.equal(scanned.length, 4);
});
