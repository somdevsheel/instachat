/**
 * One-time migration: moves comments that were embedded on Post and
 * Reel documents (`comments: [{ user, text, createdAt }]`) into the
 * Comment collection, which is all the app reads now.
 *
 *   node src/scripts/migrateEmbeddedComments.js                 copy + recount
 *   node src/scripts/migrateEmbeddedComments.js --dry-run       report only
 *   node src/scripts/migrateEmbeddedComments.js --drop-embedded copy + recount,
 *       then remove the embedded arrays (only where every comment is copied)
 *
 * Safe to re-run: each copy keeps the embedded comment's _id, so a
 * comment that was already copied is skipped, never duplicated. Comments
 * created after the new code went live are untouched.
 *
 * Run it once right after deploying, check the numbers, then run it
 * again with --drop-embedded. Until then the old arrays stay as a backup
 * (and still appear in some API responses).
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Post = require('../models/Post');
const Reel = require('../models/Reel');
const Comment = require('../models/Comment');

const DRY_RUN = process.argv.includes('--dry-run');
const DROP = process.argv.includes('--drop-embedded');

const migrateModel = async (Model, field) => {
  const stats = { docs: 0, embedded: 0, copied: 0, alreadyCopied: 0, skippedEmpty: 0, dropped: 0 };

  // Raw collection: `comments` is no longer in the schemas.
  const cursor = Model.collection.find(
    { 'comments.0': { $exists: true } },
    { projection: { comments: 1 } }
  );

  for await (const doc of cursor) {
    stats.docs += 1;
    stats.embedded += doc.comments.length;

    const rows = [];
    for (const c of doc.comments) {
      const content = typeof c.text === 'string' ? c.text.trim() : '';
      if (!c.user || !content) {
        stats.skippedEmpty += 1;
        continue;
      }
      const at = c.createdAt || c._id?.getTimestamp?.() || new Date();
      rows.push({
        _id: c._id || new mongoose.Types.ObjectId(),
        user: c.user,
        [field]: doc._id,
        content,
        replyTo: null,
        mentions: [],
        likes: [],
        likesCount: 0,
        createdAt: at,
        updatedAt: at,
      });
    }

    if (!DRY_RUN && rows.length) {
      const res = await Comment.collection.bulkWrite(
        rows.map((row) => ({
          updateOne: { filter: { _id: row._id }, update: { $setOnInsert: row }, upsert: true },
        })),
        { ordered: false }
      );
      stats.copied += res.upsertedCount;
      stats.alreadyCopied += rows.length - res.upsertedCount;
    } else {
      stats.copied += rows.length;
    }

    if (DRY_RUN) continue;

    // commentsCount = everything in the Comment collection for this doc
    // (old copied comments + anything written since the new code).
    const total = await Comment.countDocuments({ [field]: doc._id });
    const update = { $set: { commentsCount: total } };

    if (DROP) {
      const present = await Comment.countDocuments({ _id: { $in: rows.map((r) => r._id) } });
      if (present === rows.length) {
        update.$unset = { comments: '' };
        stats.dropped += 1;
      }
    }
    await Model.collection.updateOne({ _id: doc._id }, update);
  }

  return stats;
};

(async () => {
  await mongoose.connect(process.env.MONGO_URI);

  const posts = await migrateModel(Post, 'post');
  const reels = await migrateModel(Reel, 'reel');

  const mode = DRY_RUN ? 'DRY RUN (nothing written)' : DROP ? 'copy + drop embedded' : 'copy';
  console.log(`Mode: ${mode}`);
  console.table({ posts, reels });
  if (!DRY_RUN && !DROP) {
    console.log('Embedded arrays kept. Re-run with --drop-embedded once the numbers look right.');
  }

  await mongoose.disconnect();
})().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
