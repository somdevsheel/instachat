/**
 * ======================================================
 * ONE-TIME: DROP THE OLD SOCIAL-GRAPH ARRAYS FROM MONGODB
 * ======================================================
 * Follows, blocks, mutes and close friends live in PostgreSQL. The old
 * MongoDB arrays (followers, following, blockedUsers, mutedUsers,
 * closeFriends) are no longer read or written; this removes them once
 * migrateGraphToPostgres.js has been run and checked.
 *
 *   node db/scripts/dropLegacyGraphFields.js          report only
 *   node db/scripts/dropLegacyGraphFields.js --drop   report, then $unset
 *
 * The report compares every pair in the old arrays with Postgres.
 * "Not in Postgres" is expected to be small but not always zero: since
 * the move, people have unfollowed, unblocked and so on, and those
 * removals only happened in Postgres. A large number means the copy
 * script was never run; run it (before anyone uses the new code for
 * long, since it re-adds pairs) instead of dropping.
 *
 * Do not re-run migrateGraphToPostgres.js after this; there's nothing
 * left to copy.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const mongoose = require('mongoose');
const { pool } = require('../../src/config/postgres');

const DROP = process.argv.includes('--drop');
const BATCH = 5000;
const FIELDS = ['followers', 'following', 'blockedUsers', 'mutedUsers', 'closeFriends'];

const TABLES = {
  follows: ['follower_id', 'following_id'],
  blocks: ['blocker_id', 'blocked_id'],
  mutes: ['muter_id', 'muted_id'],
  close_friends: ['user_id', 'friend_id'],
};

/** How many of these (a, b) pairs exist in `table`. */
const countPresent = async (table, pairs) => {
  if (!pairs.length) return 0;
  const [a, b] = TABLES[table];
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n
       FROM unnest($1::text[], $2::text[]) AS p(a, b)
      WHERE EXISTS (SELECT 1 FROM ${table} t WHERE t.${a} = p.a AND t.${b} = p.b)`,
    [pairs.map((p) => p[0]), pairs.map((p) => p[1])]
  );
  return rows[0].n;
};

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const users = mongoose.connection.db.collection('users');

  const existing = new Set();
  for await (const u of users.find({}, { projection: { _id: 1 } })) existing.add(u._id.toString());

  const withLegacy = { $or: FIELDS.map((f) => ({ [`${f}.0`]: { $exists: true } })) };
  const stats = Object.fromEntries(Object.keys(TABLES).map((t) => [t, { pairs: 0, inPostgres: 0 }]));
  const buffers = Object.fromEntries(Object.keys(TABLES).map((t) => [t, []]));
  let usersWithLegacy = 0;

  const flush = async (table) => {
    stats[table].inPostgres += await countPresent(table, buffers[table]);
    buffers[table] = [];
  };
  const add = async (table, from, to) => {
    const a = String(from);
    const b = String(to);
    if (a === b || !existing.has(a) || !existing.has(b)) return; // never copied
    stats[table].pairs += 1;
    buffers[table].push([a, b]);
    if (buffers[table].length >= BATCH) await flush(table);
  };

  const projection = Object.fromEntries(FIELDS.map((f) => [f, 1]));
  for await (const u of users.find(withLegacy, { projection })) {
    usersWithLegacy += 1;
    for (const f of u.following || []) await add('follows', u._id, f);
    for (const f of u.followers || []) await add('follows', f, u._id);
    for (const b of u.blockedUsers || []) await add('blocks', u._id, b);
    for (const m of u.mutedUsers || []) await add('mutes', u._id, m);
    for (const c of u.closeFriends || []) await add('close_friends', u._id, c);
  }
  for (const table of Object.keys(buffers)) await flush(table);

  console.log(`Users still holding old graph arrays: ${usersWithLegacy}`);
  console.table(
    Object.fromEntries(
      Object.entries(stats).map(([t, s]) => [t, { ...s, notInPostgres: s.pairs - s.inPostgres }])
    )
  );
  console.log('(follows are counted from both sides, so pairs can be ~2x the real follows)');

  if (!DROP) {
    console.log('\nReport only. Re-run with --drop to remove the arrays.');
  } else {
    const res = await users.updateMany(withLegacy, {
      $unset: Object.fromEntries(FIELDS.map((f) => [f, ''])),
    });
    console.log(`\nDropped the old arrays from ${res.modifiedCount} user(s).`);
  }

  await mongoose.disconnect();
  await pool.end();
};

run().catch(async (err) => {
  console.error('Failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  await pool.end().catch(() => {});
  process.exit(1);
});
