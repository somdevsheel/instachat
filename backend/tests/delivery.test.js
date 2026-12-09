/**
 * ======================================================
 * DELIVERED RECEIPTS (fix.md item 34)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, wait } = require('./helpers/app');

const User = require('../src/models/user.model');
const Message = require('../src/models/message.model');

let ctx, api, sign, connect;
const u = {};
const t = {};
let chatId;

const mkUser = (name) =>
  User.create({ name, username: name, email: `${name}@delivery.dev`, password: 'password123', isVerified: true });

const send = (text) =>
  api('POST', '/api/v1/chats/message', { token: t.ann, body: { chatId, receiverId: u.bob.id, text } });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign, connect } = ctx);
  for (const name of ['ann', 'bob']) {
    u[name] = await mkUser(`d_${name}`);
    t[name] = sign(u[name].id);
  }
  await api('POST', `/api/v1/users/follow/${u.bob.id}`, { token: t.ann });
  chatId = (await api('GET', `/api/v1/chats/with/${u.bob.id}`, { token: t.ann })).json.data._id;
});

after(async () => {
  await ctx.stop();
});

test('messages to someone offline are delivered when they connect, and the sender hears', async () => {
  const r = await send('while you were out');
  assert.equal(r.status, 201);
  assert.deepEqual(r.json.data.deliveredTo, []);

  const sa = await connect(t.ann);
  const events = [];
  sa.s.on('messages_delivered', (e) => events.push(e));
  const sb = await connect(t.bob);
  try {
    await wait(400);
    assert.equal(events.length, 1);
    assert.equal(events[0].chatId, chatId);
    assert.equal(events[0].userId, u.bob.id);
    const m = await Message.findById(r.json.data._id).lean();
    assert.deepEqual(m.deliveredTo.map((d) => String(d.user)), [u.bob.id]);

    // While bob is connected, new messages are delivered at once.
    const r2 = await send('now you are here');
    assert.deepEqual(r2.json.data.deliveredTo.map((d) => String(d.user)), [u.bob.id]);

    // History carries it too.
    const hist = (await api('GET', `/api/v1/chats/${chatId}`, { token: t.ann })).json.data;
    assert.ok(hist.every((x) => x.deliveredTo.length === 1));
  } finally {
    sa.s.disconnect();
    sb.s.disconnect();
  }
});

test('reconnecting does not deliver twice', async () => {
  const sa = await connect(t.ann);
  const events = [];
  sa.s.on('messages_delivered', (e) => events.push(e));
  const sb = await connect(t.bob);
  try {
    await wait(300);
    assert.equal(events.length, 0);
  } finally {
    sa.s.disconnect();
    sb.s.disconnect();
  }
});
