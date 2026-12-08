/**
 * One-time migration: moves likes and saves out of the documents they
 * were embedded in, into the Like and Save collections the app reads now.
 *
 *   Post.likes / Reel.likes            -> Like  { user, target, kind }
 *   User.savedPosts / User.savedReels  -> Save  { user, target, kind }
 *
 *   node src/scripts/migrateLikesAndSaves.js                 copy + recount
 *   node src/scripts/migrateLikesAndSaves.js --dry-run       report only
 *   node src/scripts/migrateLikesAndSaves.js --drop-embedded copy + recount,
 *       then remove the old arrays
 *
 * Safe to re-run: rows are upserted on their unique key, so nothing is
 * duplicated, and likes/saves made since the new code went live are
 * kept. likesCount is recomputed from the Like rows.
 *
 * The arrays never recorded when something was liked or saved; copies
 * get times that keep the old order (later in the array = more recent).
 *
 * Run it right after deploying, check the numbers, then run it again
 * with --drop-embedded.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Post = require('../models/Post');
const Reel = require('../models/Reel');
const User = require('../models/user.model');
const Like = require('../models/like.model');
const Save = require('../models/save.model');

const DRY_RUN = process.argv.includes('--dry-run');
const DROP = process.argv.includes('--drop-embedded');

// Times for copied rows: in array order, ending one second before now.
const orderedTimes = (n) => {
  const end = Date.now() - 1000;
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i)));
};

const upsertAll = async (Model, rows, key) => {
  if (DRY_RUN || !rows.length) return { inserted: DRY_RUN ? rows.length : 0, existing: 0 };
  const res = await Model.collection.bulkWrite(
    rows.map((row) => ({
      updateOne: {
        filter: Object.fromEntries(key.map((k) => [k, row[k]])),
        update: { $setOnInsert: row },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return { inserted: res.upsertedCount, existing: rows.length - res.upsertedCount };
};

const migrateLikes = async (Model) => {
  const kind = Model.modelName;
  const stats = { docs: 0, embedded: 0, inserted: 0, existing: 0, dropped: 0 };
  const cursor = Model.collection.find({ 'likes.0': { $exists: true } }, { projection: { likes: 1 } });

  for await (const doc of cursor) {
    stats.docs += 1;
    const users = [...new Map(doc.likes.filter(Boolean).map((u) => [String(u), u])).values()];
    stats.embedded += users.length;
    const times = orderedTimes(users.length);
    const rows = users.map((user, i) => ({ user, target: doc._id, kind, createdAt: times[i] }));

    const r = await upsertAll(Like, rows, ['target', 'user']);
    stats.inserted += r.inserted;
    stats.existing += r.existing;
    if (DRY_RUN) continue;

    const likesCount = await Like.countDocuments({ target: doc._id });
    const update = { $set: { likesCount } };
    if (DROP) {
      update.$unset = { likes: '' };
      stats.dropped += 1;
    }
    await Model.collection.updateOne({ _id: doc._id }, update);
  }
  return stats;
};

const migrateSaves = async () => {
  const stats = { users: 0, embedded: 0, inserted: 0, existing: 0, dropped: 0 };
  const cursor = User.collection.find(
    { $or: [{ 'savedPosts.0': { $exists: true } }, { 'savedReels.0': { $exists: true } }] },
    { projection: { savedPosts: 1, savedReels: 1 } }
  );

  for await (const user of cursor) {
    stats.users += 1;
    const rows = [];
    for (const [field, kind] of [['savedPosts', 'Post'], ['savedReels', 'Reel']]) {
      const ids = [...new Map((user[field] || []).filter(Boolean).map((id) => [String(id), id])).values()];
      const times = orderedTimes(ids.length);
      ids.forEach((target, i) => rows.push({ user: user._id, target, kind, createdAt: times[i] }));
    }
    stats.embedded += rows.length;

    const r = await upsertAll(Save, rows, ['user', 'target']);
    stats.inserted += r.inserted;
    stats.existing += r.existing;

    if (!DRY_RUN && DROP) {
      await User.collection.updateOne({ _id: user._id }, { $unset: { savedPosts: '', savedReels: '' } });
      stats.dropped += 1;
    }
  }
  return stats;
};

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  await Promise.all([Like.init(), Save.init()]); // unique indexes before upserting

  const postLikes = await migrateLikes(Post);
  const reelLikes = await migrateLikes(Reel);
  const saves = await migrateSaves();

  const mode = DRY_RUN ? 'DRY RUN (nothing written)' : DROP ? 'copy + drop embedded' : 'copy';
  console.log(`Mode: ${mode}`);
  console.table({ postLikes, reelLikes, saves });
  if (!DRY_RUN && !DROP) {
    console.log('Old arrays kept. Re-run with --drop-embedded once the numbers look right.');
  }

  await mongoose.disconnect();
  // The User model opens a Redis connection (auth cache); don't wait on it.
  process.exit(0);
})().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
