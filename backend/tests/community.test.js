/**
 * ======================================================
 * GROUPS, EVENTS, MARKETPLACE (fix.md item 38)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Event = require('../src/models/Event');
const Notification = require('../src/models/notification.model');
const Message = require('../src/models/message.model');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name) =>
  User.create({ name, username: name, email: `${name}@community.dev`, password: 'password123', isVerified: true });
const key = (who, name) => `users/${u[who].id}/images/${name}.jpg`;

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['ann', 'bob', 'cy', 'eve']) {
    u[name] = await mkUser(`c_${name}`);
    t[name] = sign(u[name].id);
  }
  await api('POST', `/api/v1/users/follow/${u.bob.id}`, { token: t.ann });
  await api('POST', `/api/v1/users/follow/${u.ann.id}`, { token: t.cy });
  await api('POST', `/api/v1/users/block/${u.ann.id}`, { token: t.eve });
});

after(async () => {
  await ctx.stop();
});

test('groups: create, search, edit, posts, remove members, delete', async () => {
  const g = (await api('POST', '/api/v1/groups', { token: t.ann, body: { name: 'Hikers', description: 'Trails' } })).json.data;
  assert.equal(g.isAdmin, true);

  // Search; blocked creators are hidden.
  const found = (await api('GET', '/api/v1/groups?q=hik', { token: t.bob })).json.data;
  assert.ok(found.some((x) => x._id === g._id));
  assert.equal((await api('GET', '/api/v1/groups?q=hik', { token: t.eve })).json.data.length, 0);
  assert.equal((await api('GET', `/api/v1/groups/${g._id}`, { token: t.eve })).status, 404);

  // Only admins edit.
  assert.equal((await api('PATCH', `/api/v1/groups/${g._id}`, { token: t.bob, body: { name: 'x' } })).status, 403);
  const edited = await api('PATCH', `/api/v1/groups/${g._id}`, { token: t.ann, body: { name: 'Hill walkers' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.data.name, 'Hill walkers');

  // Members post; others can read but not post.
  assert.equal((await api('POST', `/api/v1/groups/${g._id}/posts`, { token: t.bob, body: { text: 'hi' } })).status, 403);
  await api('PUT', `/api/v1/groups/${g._id}/membership`, { token: t.bob });
  const p = await api('POST', `/api/v1/groups/${g._id}/posts`, {
    token: t.bob,
    body: { text: 'first walk', imageKey: key('bob', 'walk') },
  });
  assert.equal(p.status, 201);
  assert.ok(p.json.data.image.url.endsWith('walk.jpg'));
  assert.equal((await api('POST', `/api/v1/groups/${g._id}/posts`, { token: t.bob, body: {} })).status, 400);
  const feed = (await api('GET', `/api/v1/groups/${g._id}/posts`, { token: t.cy })).json;
  assert.equal(feed.data.length, 1);
  assert.equal(feed.data[0].canDelete, false);
  // The admin heard about it.
  assert.equal(await Notification.countDocuments({ recipient: u.ann._id, type: 'group_post' }), 1);

  // The creator can't leave; admins can remove members and their posts.
  assert.equal((await api('PUT', `/api/v1/groups/${g._id}/membership`, { token: t.ann })).status, 400);
  assert.equal((await api('DELETE', `/api/v1/groups/${g._id}/posts/${p.json.data._id}`, { token: t.ann })).status, 200);
  assert.equal((await api('DELETE', `/api/v1/groups/${g._id}/members/${u.bob.id}`, { token: t.ann })).status, 200);
  assert.equal((await api('GET', `/api/v1/groups/${g._id}`, { token: t.bob })).json.data.isMember, false);

  assert.equal((await api('DELETE', `/api/v1/groups/${g._id}`, { token: t.bob })).status, 403);
  assert.equal((await api('DELETE', `/api/v1/groups/${g._id}`, { token: t.ann })).status, 200);
  assert.equal((await api('GET', `/api/v1/groups/${g._id}`, { token: t.ann })).status, 404);
});

test('events: create, edit, invite, reminders, past/upcoming, delete', async () => {
  const inTwoDays = new Date(Date.now() + 2 * 86400000).toISOString();
  assert.equal(
    (await api('POST', '/api/v1/events', { token: t.ann, body: { name: 'Old', date: '2001-01-01' } })).status,
    400
  );
  const e = (await api('POST', '/api/v1/events', { token: t.ann, body: { name: 'Picnic', date: inTwoDays } })).json.data;
  assert.equal(e.isHost, true);

  // Edit (host only).
  assert.equal((await api('PATCH', `/api/v1/events/${e._id}`, { token: t.bob, body: { name: 'x' } })).status, 403);
  const soon = new Date(Date.now() + 30 * 60000).toISOString();
  const ed = await api('PATCH', `/api/v1/events/${e._id}`, { token: t.ann, body: { location: 'Park', date: soon } });
  assert.equal(ed.status, 200);
  assert.equal(ed.json.data.location, 'Park');

  // Invites: only connected people; eve (blocked) can't be invited.
  assert.equal((await api('POST', `/api/v1/events/${e._id}/invite`, { token: t.ann, body: { userIds: [u.eve.id] } })).status, 403);
  const inv = await api('POST', `/api/v1/events/${e._id}/invite`, { token: t.ann, body: { userIds: [u.bob.id, u.cy.id] } });
  assert.deepEqual(inv.json.data, { invited: 2, skipped: 0 });
  const again = await api('POST', `/api/v1/events/${e._id}/invite`, { token: t.ann, body: { userIds: [u.bob.id] } });
  assert.deepEqual(again.json.data, { invited: 0, skipped: 1 });
  assert.equal(await Notification.countDocuments({ recipient: u.bob._id, type: 'event_invite' }), 1);
  // Not going → can't invite.
  assert.equal((await api('POST', `/api/v1/events/${e._id}/invite`, { token: t.cy, body: { userIds: [u.ann.id] } })).status, 403);

  // "mine" includes invites.
  assert.ok((await api('GET', '/api/v1/events?when=mine', { token: t.bob })).json.data.some((x) => x._id === e._id && x.isInvited));

  // bob goes; the reminder goes out once (the event is in 30 minutes).
  // (Required here: services must load after the test app set up Postgres.)
  const { sendDueReminders } = require('../src/jobs/eventReminders');
  await api('PUT', `/api/v1/events/${e._id}/rsvp`, { token: t.bob });
  assert.equal((await api('PUT', `/api/v1/events/${e._id}/rsvp`, { token: t.ann })).status, 400, 'host stays');
  assert.equal(await sendDueReminders(), 1);
  assert.equal(await sendDueReminders(), 0);
  const reminder = await Notification.findOne({ recipient: u.bob._id, type: 'event_reminder' }).lean();
  assert.match(reminder.message, /Picnic starts in/);

  // Past events show under when=past.
  await Event.create({ name: 'Last year', date: new Date(Date.now() - 400 * 86400000), host: u.ann._id, attendees: [u.ann._id] });
  const past = (await api('GET', '/api/v1/events?when=past', { token: t.bob })).json.data.map((x) => x.name);
  assert.ok(past.includes('Last year'));
  assert.ok(!(await api('GET', '/api/v1/events', { token: t.bob })).json.data.some((x) => x.name === 'Last year'));

  assert.equal((await api('DELETE', `/api/v1/events/${e._id}`, { token: t.bob })).status, 403);
  assert.equal((await api('DELETE', `/api/v1/events/${e._id}`, { token: t.ann })).status, 200);
});

test('groups sort by popularity; events filter by range and location', async () => {
  const Group = require('../src/models/Group');
  await Group.create({ name: 'Sortable small', createdAt: new Date(Date.now() - 60000), creator: u.cy._id, admins: [u.cy._id], members: [u.cy._id] });
  await Group.create({ name: 'Sortable big', creator: u.cy._id, admins: [u.cy._id], members: [u.cy._id, u.bob._id, u.ann._id] });
  const popular = (await api('GET', '/api/v1/groups?q=sortable&sort=popular', { token: t.bob })).json.data;
  assert.deepEqual(popular.map((g) => g.name), ['Sortable big', 'Sortable small']);
  assert.equal(popular[0].membersCount, 3);
  assert.equal(popular[0].creator.username, 'c_cy');
  assert.equal(popular[0].isMember, true);
  assert.equal(popular[0].members, undefined);
  // eve blocked ann: groups ann made are hidden in both list modes.
  await Group.create({ name: 'Sortable by ann', creator: u.ann._id, admins: [u.ann._id], members: [u.ann._id] });
  const eveSees = (await api('GET', '/api/v1/groups?q=sortable&sort=popular', { token: t.eve })).json.data;
  assert.ok(!eveSees.some((g) => g.name === 'Sortable by ann'));
  assert.equal(eveSees.length, 2);
  const newest = (await api('GET', '/api/v1/groups?q=sortable', { token: t.cy })).json.data
    .filter((g) => g.name !== 'Sortable by ann');
  assert.deepEqual(newest.map((g) => g.name), ['Sortable big', 'Sortable small']);

  const day = 86400000;
  await Event.create({ name: 'Range soon', date: new Date(Date.now() + 2 * day), location: 'Lisbon harbour', host: u.cy._id, attendees: [u.cy._id] });
  await Event.create({ name: 'Range later', date: new Date(Date.now() + 20 * day), location: 'Porto', host: u.cy._id, attendees: [u.cy._id] });
  await Event.create({ name: 'Range far', date: new Date(Date.now() + 90 * day), location: 'Lisbon', host: u.cy._id, attendees: [u.cy._id] });
  const names = async (qs) =>
    (await api('GET', `/api/v1/events?q=range&${qs}`, { token: t.bob })).json.data.map((e) => e.name);
  assert.deepEqual(await names(''), ['Range soon', 'Range later', 'Range far']);
  assert.deepEqual(await names('range=week'), ['Range soon']);
  assert.deepEqual(await names('range=month'), ['Range soon', 'Range later']);
  assert.deepEqual(await names('location=lisbon'), ['Range soon', 'Range far']);
  assert.deepEqual(await names('range=bogus&location=(['), []);
});

test('marketplace: photos, filters, edit, sold, message the seller', async () => {
  const mk = (body) => api('POST', '/api/v1/marketplace', { token: t.ann, body });
  const bike = (
    await mk({ title: 'Red bike', price: 120, category: 'Sports', imageKeys: [key('ann', 'b1'), key('ann', 'b2')] })
  ).json.data;
  assert.equal(bike.images.length, 2);
  assert.equal(bike.isMine, true);
  await mk({ title: 'Lamp', price: 15, category: 'Home' });
  await mk({ title: 'Blue bike', price: 300, category: 'Sports' });
  assert.equal((await mk({ title: 'x', price: -1 })).status, 400);
  assert.equal((await mk({ title: 'x', price: 1, imageKeys: Array(7).fill(0).map((_, i) => key('ann', `p${i}`)) })).status, 400);

  const list = async (q) => (await api('GET', `/api/v1/marketplace${q}`, { token: t.bob })).json.data.map((l) => l.title);
  assert.deepEqual((await list('?q=bike&sort=price_asc')), ['Red bike', 'Blue bike']);
  assert.deepEqual((await list('?category=Sports&maxPrice=200')), ['Red bike']);
  assert.deepEqual((await list('?minPrice=100&sort=price_desc')), ['Blue bike', 'Red bike']);
  assert.equal((await api('GET', '/api/v1/marketplace', { token: t.eve })).json.data.length, 0, 'blocked seller hidden');

  // Edit (seller only): drop a photo, change price.
  assert.equal((await api('PATCH', `/api/v1/marketplace/${bike._id}`, { token: t.bob, body: { price: 1 } })).status, 403);
  const ed = await api('PATCH', `/api/v1/marketplace/${bike._id}`, {
    token: t.ann,
    body: { price: 100, imageKeys: [key('ann', 'b2')] },
  });
  assert.equal(ed.status, 200);
  assert.equal(ed.json.data.price, 100);
  assert.equal(ed.json.data.images.length, 1);

  // Message the seller: a 1-to-1 message with the listing attached.
  const m = await api('POST', `/api/v1/marketplace/${bike._id}/message`, { token: t.bob, body: {} });
  assert.equal(m.status, 201);
  assert.match(m.json.data.text, /Red bike/);
  assert.equal(m.json.data.listing.title, 'Red bike');
  assert.equal(await Message.countDocuments({ listing: bike._id }), 1);
  assert.equal((await api('POST', `/api/v1/marketplace/${bike._id}/message`, { token: t.ann, body: {} })).status, 400);

  // Sold: hidden from browsing, still in "my listings", can't be messaged about.
  assert.equal((await api('PUT', `/api/v1/marketplace/${bike._id}/sold`, { token: t.ann, body: { isSold: true } })).status, 200);
  assert.ok(!(await list('?q=bike')).includes('Red bike'));
  assert.ok((await list('?q=bike&includeSold=true')).includes('Red bike'));
  const mine = (await api('GET', '/api/v1/marketplace?seller=me', { token: t.ann })).json.data;
  assert.equal(mine.length, 3);
  assert.equal((await api('POST', `/api/v1/marketplace/${bike._id}/message`, { token: t.bob, body: {} })).status, 400);

  assert.equal((await api('DELETE', `/api/v1/marketplace/${bike._id}`, { token: t.ann })).status, 200);
});
