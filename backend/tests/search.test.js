/**
 * ======================================================
 * USER SEARCH
 * ======================================================
 * Prefix search on username and display name, both served by indexes.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');

let ctx, api, sign, pool;
const u = {};

const mk = (username, name, extra = {}) =>
  User.create({ username, name, email: `${username}@search.dev`, password: 'password123', isVerified: true, ...extra });

const search = async (q, who = u.me) =>
  (await api('GET', `/api/v1/users/search?q=${encodeURIComponent(q)}`, { token: sign(who.id) })).json.data.map(
    (x) => x.username
  );

before(async () => {
  ctx = await startTestApp();
  ({ api, sign, pool } = ctx);
  await User.init(); // make sure the indexes exist before explain()

  u.me = await mk('searcher', 'Search Er');
  u.ali = await mk('ali', 'Zed Person');
  u.alice = await mk('alice', 'Alice Rivera');
  u.alicia = await mk('alicia_k', 'Someone Else');
  u.byName = await mk('xyz123', 'ALIya Khan');
  u.banned = await mk('alibanned', 'Ali Banned', { isBanned: true });
  u.blocker = await mk('aliblocks', 'Ali Blocks');
  await pool.query('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [u.blocker.id, u.me.id]);
});

after(async () => {
  await ctx.stop();
});

test('matches username prefixes, exact match first, then shorter usernames', async () => {
  const r = await search('ali');
  assert.deepEqual(r.slice(0, 3), ['ali', 'alice', 'alicia_k']);
});

test('matches display names by prefix, ignoring case', async () => {
  assert.ok((await search('aliya')).includes('xyz123'));
  assert.ok((await search('ALICE R')).includes('alice'));
  assert.deepEqual(await search('rivera'), [], 'prefix only, not any word');
});

test('a leading @ and capitals are ignored for usernames', async () => {
  assert.deepEqual((await search('@ALIC')).slice(0, 2), ['alice', 'alicia_k']);
});

test('results include the display name and leave out self, banned and blocking users', async () => {
  const res = await api('GET', '/api/v1/users/search?q=ali', { token: sign(u.me.id) });
  const names = res.json.data.map((x) => x.username);
  assert.ok(!names.includes('alibanned'));
  assert.ok(!names.includes('aliblocks'));
  assert.equal(res.json.data.find((x) => x.username === 'alice').name, 'Alice Rivera');
  assert.ok(!(await search('search')).includes('searcher'));
});

test('regex characters are treated literally', async () => {
  assert.deepEqual(await search('a.*'), []);
});

test('both lookups use an index, not a collection scan', async () => {
  const plan = (explain) => JSON.stringify(explain.queryPlanner?.winningPlan || explain);

  const byUsername = await User.find({ username: { $regex: '^ali' } }).explain('queryPlanner');
  assert.match(plan(byUsername), /IXSCAN/);
  assert.doesNotMatch(plan(byUsername), /COLLSCAN/);

  const byName = await User.find({ name: { $gte: 'ali', $lt: 'ali￿' } })
    .collation(User.NAME_SEARCH_COLLATION)
    .explain('queryPlanner');
  assert.match(plan(byName), /IXSCAN/);
  assert.doesNotMatch(plan(byName), /COLLSCAN/);
});
