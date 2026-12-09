/**
 * ======================================================
 * STORY ARCHIVE, HIGHLIGHTS, MENTIONS, REPLIES (fix.md item 32)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Story = require('../src/models/Story');
const Message = require('../src/models/message.model');
const Notification = require('../src/models/notification.model');
const Highlight = require('../src/models/highlight.model');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name, extra = {}) =>
  User.create({ name, username: name, email: `${name}@stories.dev`, password: 'password123', isVerified: true, ...extra });

const mkStory = (owner, { expired = false, mentions = [] } = {}) =>
  Story.create({
    user: owner._id,
    media: { type: 'image', key: `users/${owner.id}/s.jpg`, url: 'https://cdn/s.jpg' },
    mentions,
    expiresAt: new Date(Date.now() + (expired ? -1 : 1) * 3600 * 1000),
  });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  u.amy = await mkUser('s_amy');
  u.bo = await mkUser('s_bo');
  u.priv = await mkUser('s_priv', { isPrivate: true });
  u.out = await mkUser('s_out');
  for (const k of Object.keys(u)) t[k] = sign(u[k].id);
  await api('POST', `/api/v1/users/follow/${u.amy.id}`, { token: t.bo });
});

after(async () => {
  await ctx.stop();
});

test('stories posted with mentions notify the people tagged', async () => {
  const r = await api('POST', '/api/v1/stories', {
    token: t.amy,
    body: { key: `users/${u.amy.id}/m.jpg`, mediaType: 'image', mentions: ['@s_bo', 's_priv', 's_amy', 'nobody'] },
  });
  assert.equal(r.status, 201);
  assert.deepEqual(r.json.data.mentions.map((m) => m.username).sort(), ['s_bo', 's_priv']);
  await new Promise((res) => setTimeout(res, 100));
  const n = await Notification.find({ type: 'story_mention', story: r.json.data._id }).lean();
  assert.equal(n.length, 2);
});

test('expired stories leave the tray but stay in the archive', async () => {
  const live = await mkStory(u.amy);
  const old = await mkStory(u.amy, { expired: true });
  const feed = (await api('GET', '/api/v1/stories/feed', { token: t.bo })).json.data;
  const ids = feed.flatMap((g) => g.stories.map((s) => s._id));
  assert.ok(ids.includes(live.id));
  assert.ok(!ids.includes(old.id));

  const archive = await api('GET', '/api/v1/stories/archive?limit=2', { token: t.amy });
  assert.equal(archive.status, 200);
  assert.equal(archive.json.data.length, 2);
  assert.ok(archive.json.hasMore);
  const all = (await api('GET', '/api/v1/stories/archive?limit=60', { token: t.amy })).json.data;
  assert.ok(all.find((s) => s._id === old.id && s.isActive === false));
  // Only your own archive.
  const bos = (await api('GET', '/api/v1/stories/archive', { token: t.bo })).json.data;
  assert.equal(bos.length, 0);

  // An expired story can't be opened by others (not in a highlight).
  assert.equal((await api('GET', `/api/v1/stories/${old.id}`, { token: t.bo })).status, 404);
  assert.equal((await api('GET', `/api/v1/stories/${old.id}`, { token: t.amy })).status, 200);
});

test('mentioned people can open the story even without access to the account', async () => {
  const s = await mkStory(u.priv, { mentions: [u.amy._id] });
  assert.equal((await api('GET', `/api/v1/stories/${s.id}`, { token: t.amy })).status, 200);
  assert.equal((await api('GET', `/api/v1/stories/${s.id}`, { token: t.out })).status, 404);
});

test('highlights: create, view, edit, and they keep expired stories visible', async () => {
  const a = await mkStory(u.amy, { expired: true });
  const b = await mkStory(u.amy);
  const other = await mkStory(u.bo);

  assert.equal(
    (await api('POST', '/api/v1/stories/highlights', { token: t.amy, body: { title: 'Trip', storyIds: [a.id, other.id] } })).status,
    400,
    'only your own stories'
  );
  assert.equal((await api('POST', '/api/v1/stories/highlights', { token: t.amy, body: { title: ' ', storyIds: [a.id] } })).status, 400);

  const c = await api('POST', '/api/v1/stories/highlights', {
    token: t.amy,
    body: { title: '  Summer trip  ', storyIds: [a.id, b.id], coverStoryId: b.id },
  });
  assert.equal(c.status, 201);
  const h = c.json.data;
  assert.equal(h.title, 'Summer trip');
  assert.equal(h.count, 2);
  assert.equal(h.cover._id, b.id);

  const list = (await api('GET', `/api/v1/stories/highlights/user/${u.amy.id}`, { token: t.out })).json.data;
  assert.equal(list.length, 1);
  const one = (await api('GET', `/api/v1/stories/highlights/${h._id}`, { token: t.out })).json.data;
  assert.deepEqual(one.stories.map((s) => s._id), [a.id, b.id].sort((x, y) => (x < y ? -1 : 1)));
  assert.equal(one.user.isPrivate, undefined);
  // The expired story opens now that it's in a highlight.
  assert.equal((await api('GET', `/api/v1/stories/${a.id}`, { token: t.out })).status, 200);

  // Others can't edit it.
  assert.equal((await api('PATCH', `/api/v1/stories/highlights/${h._id}`, { token: t.bo, body: { title: 'x' } })).status, 404);
  const e = await api('PATCH', `/api/v1/stories/highlights/${h._id}`, {
    token: t.amy,
    body: { title: 'Trip', removeStoryIds: [b.id] },
  });
  assert.equal(e.status, 200);
  assert.equal(e.json.data.count, 1);
  assert.equal(e.json.data.cover._id, a.id, 'cover falls back when its story leaves');

  // Deleting the last story deletes the highlight.
  assert.equal((await api('DELETE', `/api/v1/stories/${a.id}`, { token: t.amy })).status, 200);
  assert.equal(await Highlight.countDocuments({ _id: h._id }), 0);
});

test("private accounts' highlights are only for followers", async () => {
  const s = await mkStory(u.priv);
  await Highlight.create({ user: u.priv._id, title: 'Me', stories: [s._id] });
  assert.equal((await api('GET', `/api/v1/stories/highlights/user/${u.priv.id}`, { token: t.out })).status, 403);
  assert.equal((await api('GET', `/api/v1/stories/highlights/user/${u.priv.id}`, { token: t.priv })).status, 200);
});

test('replying to a story sends a direct message to its owner', async () => {
  const s = await mkStory(u.amy);
  const r = await api('POST', `/api/v1/stories/${s.id}/reply`, { token: t.bo, body: { text: 'nice!' } });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.story._id, s.id);
  const m = await Message.findById(r.json.data._id).lean();
  assert.equal(String(m.receiver), u.amy.id);

  assert.equal((await api('POST', `/api/v1/stories/${s.id}/reply`, { token: t.amy, body: { text: 'me' } })).status, 400);
  assert.equal((await api('POST', `/api/v1/stories/${s.id}/reply`, { token: t.bo, body: { text: ' ' } })).status, 400);
  const old = await mkStory(u.amy, { expired: true });
  assert.equal((await api('POST', `/api/v1/stories/${old.id}/reply`, { token: t.bo, body: { text: 'hi' } })).status, 404);
  const ps = await mkStory(u.priv);
  assert.equal((await api('POST', `/api/v1/stories/${ps.id}/reply`, { token: t.out, body: { text: 'hi' } })).status, 404);

  // The chat API checks story replies too.
  const chat = (await api('GET', `/api/v1/chats/with/${u.amy.id}`, { token: t.bo })).json.data;
  const bad = await api('POST', '/api/v1/chats/message', {
    token: t.bo,
    body: { chatId: chat._id, receiverId: u.amy.id, text: 'x', storyId: ps.id },
  });
  assert.equal(bad.status, 400);
});
