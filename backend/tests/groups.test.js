/**
 * ======================================================
 * GROUP CHATS (fix.md item 31)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, wait } = require('./helpers/app');

const User = require('../src/models/user.model');
const Chat = require('../src/models/chat.model');
const Message = require('../src/models/message.model');

let ctx, api, sign, connect;
const u = {};
const t = {};
let group;

const mkUser = (name) =>
  User.create({ name, username: name, email: `${name}@groups.dev`, password: 'password123', isVerified: true });

const send = (who, chatId, text, extra = {}) =>
  api('POST', '/api/v1/chats/message', { token: t[who], body: { chatId, text, ...extra } });

const history = async (who, chatId) =>
  (await api('GET', `/api/v1/chats/${chatId}`, { token: t[who] })).json.data;

const unread = async (who) =>
  (await api('GET', '/api/v1/chats/unread-count', { token: t[who] })).json.data.count;

before(async () => {
  ctx = await startTestApp();
  ({ api, sign, connect } = ctx);
  for (const name of ['ann', 'bob', 'cy', 'dee', 'eve', 'fox']) {
    u[name] = await mkUser(`g_${name}`);
    t[name] = sign(u[name].id);
  }
  // ann follows bob, cy and fox; dee follows ann. eve is a stranger.
  for (const who of ['bob', 'cy', 'fox']) {
    await api('POST', `/api/v1/users/follow/${u[who].id}`, { token: t.ann });
  }
  await api('POST', `/api/v1/users/follow/${u.ann.id}`, { token: t.dee });
  // fox blocks ann.
  await api('POST', `/api/v1/users/block/${u.ann.id}`, { token: t.fox });
});

after(async () => {
  await ctx.stop();
});

test('creating a group: only people you follow or who follow you, at least two', async () => {
  const create = (userIds, name = 'Trip') =>
    api('POST', '/api/v1/chats/groups', { token: t.ann, body: { name, userIds } });

  assert.equal((await create([u.bob.id])).status, 400, 'needs two others');
  assert.equal((await create([u.bob.id, u.eve.id])).status, 403, 'stranger');
  assert.equal((await create([u.bob.id, u.fox.id])).status, 403, 'blocked');
  assert.equal((await create([u.bob.id, 'nope'])).status, 400);

  const r = await create([u.bob.id, u.cy.id]);
  assert.equal(r.status, 201);
  group = r.json.data;
  assert.equal(group.isGroup, true);
  assert.equal(group.groupName, 'Trip');
  assert.deepEqual(group.admins.map(String), [u.ann.id]);
  assert.equal(group.participants.length, 3);
  assert.ok(group.participants[0].username);
  assert.equal(group.historyFrom, undefined);

  // "ann created the group" is the first message, and in everyone's inbox.
  const msgs = await history('bob', group._id);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].type, 'system');
  assert.match(msgs[0].text, /created the group/);
  const inbox = (await api('GET', '/api/v1/chats', { token: t.cy })).json.data;
  assert.ok(inbox.some((c) => c._id === group._id && c.isGroup && c.unreadCount === 1));
});

test('messages reach every member live, with unread counts', async () => {
  const sb = await connect(t.bob);
  const sc = await connect(t.cy);
  const se = await connect(t.eve);
  const got = { bob: [], cy: [], eve: [] };
  sb.s.on('message_received', (m) => got.bob.push(m));
  sc.s.on('message_received', (m) => got.cy.push(m));
  se.s.on('message_received', (m) => got.eve.push(m));
  try {
    const before = await unread('bob');
    const r = await send('ann', group._id, 'hello all');
    assert.equal(r.status, 201);
    assert.equal(r.json.data.receiver, null);
    await wait(300);
    assert.equal(got.bob.length, 1);
    assert.equal(got.cy.length, 1);
    assert.equal(got.eve.length, 0);
    assert.equal(got.bob[0].text, 'hello all');
    assert.equal(await unread('bob'), before + 1);

    // Reading the group clears it.
    await api('POST', `/api/v1/chats/${group._id}/read`, { token: t.bob });
    assert.equal(await unread('bob'), 0);
  } finally {
    [sb, sc, se].forEach((x) => x.s.disconnect());
  }

  // Outsiders can't send or read.
  assert.equal((await send('eve', group._id, 'hi')).status, 403);
  assert.equal((await api('GET', `/api/v1/chats/${group._id}`, { token: t.eve })).status, 404);
  // Story replies don't go to groups.
  assert.equal((await send('bob', group._id, 'x', { storyId: u.ann.id })).status, 400);
});

test('unsending in a group reaches all members; system messages cannot be unsent', async () => {
  const sc = await connect(t.cy);
  const deleted = [];
  sc.s.on('message_deleted', (d) => deleted.push(d));
  try {
    const m = (await send('bob', group._id, 'oops')).json.data;
    const r = await api('POST', `/api/v1/chats/message/${m._id}/delete`, { token: t.bob, body: { mode: 'everyone' } });
    assert.equal(r.status, 200);
    await wait(300);
    assert.ok(deleted.some((d) => d.messageId === m._id));
  } finally {
    sc.s.disconnect();
  }
  const sys = await Message.findOne({ chat: group._id, type: 'system' });
  const r = await api('POST', `/api/v1/chats/message/${sys.id}/delete`, { token: t.ann, body: { mode: 'everyone' } });
  assert.equal(r.status, 403);
  assert.equal(
    (await api('PUT', `/api/v1/chats/message/${sys.id}/reaction`, { token: t.bob, body: { emoji: '👍' } })).status,
    404
  );
});

test('only admins rename, add, remove and change admins', async () => {
  const id = group._id;
  assert.equal((await api('PATCH', `/api/v1/chats/${id}/group`, { token: t.bob, body: { name: 'x' } })).status, 403);
  assert.equal((await api('POST', `/api/v1/chats/${id}/members`, { token: t.bob, body: { userIds: [u.dee.id] } })).status, 403);
  assert.equal((await api('DELETE', `/api/v1/chats/${id}/members/${u.cy.id}`, { token: t.bob })).status, 403);
  assert.equal((await api('PUT', `/api/v1/chats/${id}/admins/${u.bob.id}`, { token: t.bob, body: { admin: true } })).status, 403);

  const rn = await api('PATCH', `/api/v1/chats/${id}/group`, { token: t.ann, body: { name: '  Beach  ' } });
  assert.equal(rn.status, 200);
  assert.equal(rn.json.data.groupName, 'Beach');

  const mk = await api('PUT', `/api/v1/chats/${id}/admins/${u.bob.id}`, { token: t.ann, body: { admin: true } });
  assert.equal(mk.status, 200);
  assert.deepEqual(mk.json.data.admins.map(String).sort(), [u.ann.id, u.bob.id].sort());

  const texts = (await history('cy', id)).filter((m) => m.type === 'system').map((m) => m.text);
  assert.ok(texts.some((x) => /named the group "Beach"/.test(x)));
  assert.ok(texts.some((x) => /made g_bob an admin/.test(x)));
});

test('people added later only see messages from when they joined', async () => {
  const id = group._id;
  await send('ann', id, 'before dee');
  await wait(5);

  // eve isn't connected to ann; dee follows ann, so dee can be added.
  assert.equal((await api('POST', `/api/v1/chats/${id}/members`, { token: t.ann, body: { userIds: [u.eve.id] } })).status, 403);
  const add = await api('POST', `/api/v1/chats/${id}/members`, { token: t.ann, body: { userIds: [u.dee.id] } });
  assert.equal(add.status, 200);
  assert.equal(add.json.data.participants.length, 4);
  assert.equal((await api('POST', `/api/v1/chats/${id}/members`, { token: t.ann, body: { userIds: [u.dee.id] } })).status, 400);

  await send('bob', id, 'after dee');
  const seen = (await history('dee', id)).map((m) => m.text);
  assert.ok(!seen.includes('before dee'));
  assert.ok(!seen.some((x) => /created the group/.test(x)));
  assert.ok(seen.includes('after dee'));
  assert.ok(seen.some((x) => /added g_dee/.test(x)));

  const inbox = (await api('GET', '/api/v1/chats', { token: t.dee })).json.data;
  assert.equal(inbox.find((c) => c._id === id).unreadCount, 2);
});

test('removed members lose access and their unread count clears', async () => {
  const id = group._id;
  const sd = await connect(t.dee);
  const events = [];
  sd.s.on('removed_from_group', (e) => events.push(e));
  try {
    await send('ann', id, 'unread for dee');
    assert.ok((await unread('dee')) > 0);
    const r = await api('DELETE', `/api/v1/chats/${id}/members/${u.dee.id}`, { token: t.bob });
    assert.equal(r.status, 200);
    await wait(300);
    assert.deepEqual(events, [{ chatId: id }]);
  } finally {
    sd.s.disconnect();
  }
  assert.equal(await unread('dee'), 0);
  assert.equal((await api('GET', `/api/v1/chats/${id}`, { token: t.dee })).status, 404);
  assert.equal((await send('dee', id, 'still here?')).status, 403);
});

test('the last admin leaving hands the group on; the last member leaving deletes it', async () => {
  const id = group._id;
  // Leave admin rights to ann only, then ann leaves.
  await api('PUT', `/api/v1/chats/${id}/admins/${u.bob.id}`, { token: t.ann, body: { admin: false } });
  assert.equal(
    (await api('PUT', `/api/v1/chats/${id}/admins/${u.ann.id}`, { token: t.ann, body: { admin: false } })).status,
    400,
    'a group needs an admin'
  );
  const leave = await api('DELETE', `/api/v1/chats/${id}/members/${u.ann.id}`, { token: t.ann });
  assert.equal(leave.status, 200);
  assert.equal(leave.json.data.left, true);

  let chat = await Chat.findById(id).lean();
  assert.deepEqual(chat.participants.map(String), [u.bob.id, u.cy.id]);
  assert.equal(chat.admins.length, 1, 'someone was made admin');

  await api('DELETE', `/api/v1/chats/${id}/members/${u.bob.id}`, { token: t.bob });
  await api('DELETE', `/api/v1/chats/${id}/members/${u.cy.id}`, { token: t.cy });
  chat = await Chat.findById(id).lean();
  assert.equal(chat, null);
  assert.equal(await Message.countDocuments({ chat: id }), 0);
});

test('1-to-1 chats still need a receiver', async () => {
  const c = (await api('GET', `/api/v1/chats/with/${u.bob.id}`, { token: t.ann })).json.data;
  assert.equal((await send('ann', c._id, 'no receiver')).status, 400);
  assert.equal((await send('ann', c._id, 'hi', { receiverId: u.bob.id })).status, 201);
});
