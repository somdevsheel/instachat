/**
 * ======================================================
 * REEL COMMENTS + EMBEDDED-COMMENT MIGRATION
 * ======================================================
 * Reel comments live in the Comment collection (like post comments).
 * Responses carry both `content` and the old `text` field for app
 * versions already installed. The migration script copies comments
 * that were embedded on Post/Reel documents.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFile } = require('child_process');
const mongoose = require('mongoose');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Reel = require('../src/models/Reel');
const Comment = require('../src/models/Comment');

let ctx, api, sign;
let n = 0;

const mkUser = (extra = {}) => {
  n += 1;
  return User.create({
    name: `cm${n}`,
    username: `cm${n}`,
    email: `cm${n}@comments.dev`,
    password: 'password123',
    isVerified: true,
    ...extra,
  });
};

const SCRIPT = path.join(__dirname, '../src/scripts/migrateEmbeddedComments.js');
const runMigration = (...args) =>
  new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [SCRIPT, ...args],
      { cwd: path.join(__dirname, '..'), env: { ...process.env, MONGO_URI: ctx.mongoUri }, timeout: 60000 },
      (err, stdout, stderr) => (err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve(stdout))
    );
  });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
});

after(async () => {
  await ctx.stop();
});

test('adding a reel comment stores a Comment document and bumps the count', async () => {
  const owner = await mkUser();
  const viewer = await mkUser();
  const reel = await Reel.create({ user: owner._id, videoKey: 'k', videoUrl: 'x' });

  const r = await api('POST', `/api/v1/reels/${reel.id}/comments`, {
    token: sign(viewer.id),
    body: { text: '  nice one  ' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.content, 'nice one');
  assert.equal(r.json.data.text, 'nice one', 'old field kept for installed apps');
  assert.equal(r.json.data.user.username, viewer.username);
  assert.equal(r.json.data.likes, undefined);

  const stored = await Comment.findById(r.json.data._id).lean();
  assert.equal(String(stored.reel), reel.id);
  assert.equal((await Reel.findById(reel.id).lean()).commentsCount, 1);
});

test('reel comments come back oldest first with text and content', async () => {
  const owner = await mkUser();
  const a = await mkUser();
  const reel = await Reel.create({ user: owner._id, videoKey: 'k', videoUrl: 'x' });
  const token = sign(a.id);
  for (const text of ['first', 'second', 'third']) {
    await api('POST', `/api/v1/reels/${reel.id}/comments`, { token, body: { text } });
  }

  const r = await api('GET', `/api/v1/reels/${reel.id}/comments`, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data.map((c) => c.text), ['first', 'second', 'third']);
  assert.deepEqual(r.json.data.map((c) => c.content), ['first', 'second', 'third']);
});

test('empty reel comments are rejected', async () => {
  const owner = await mkUser();
  const reel = await Reel.create({ user: owner._id, videoKey: 'k', videoUrl: 'x' });
  const r = await api('POST', `/api/v1/reels/${reel.id}/comments`, {
    token: sign(owner.id),
    body: { text: '   ' },
  });
  assert.equal(r.status, 400);
  assert.equal(await Comment.countDocuments({ reel: reel._id }), 0);
});

test('migration copies embedded comments once, keeps ids, recounts, then drops on request', async () => {
  const owner = await mkUser();
  const a = await mkUser();
  const b = await mkUser();

  // Old-style documents, written raw: `comments` is no longer in the schemas.
  const reelId = new mongoose.Types.ObjectId();
  const postId = new mongoose.Types.ObjectId();
  const c1 = new mongoose.Types.ObjectId();
  const c2 = new mongoose.Types.ObjectId();
  const c3 = new mongoose.Types.ObjectId();
  const t0 = new Date('2025-01-01T10:00:00Z');
  const t1 = new Date('2025-01-02T10:00:00Z');
  await Reel.collection.insertOne({
    _id: reelId, user: owner._id, videoKey: 'k', videoUrl: 'x', commentsCount: 2,
    comments: [
      { _id: c1, user: a._id, text: 'old reel comment', createdAt: t0 },
      { _id: c2, user: b._id, text: 'another', createdAt: t1 },
    ],
  });
  await Post.collection.insertOne({
    _id: postId, user: owner._id, caption: 'old post', commentsCount: 1,
    comments: [{ _id: c3, user: a._id, text: 'old post comment', createdAt: t0 }],
  });
  // A comment made through the new code before the migration ran.
  await Comment.create({ user: b._id, reel: reelId, content: 'made after deploy' });

  await runMigration('--dry-run');
  assert.equal(await Comment.countDocuments({ reel: reelId }), 1, 'dry run writes nothing');

  await runMigration();
  await runMigration(); // re-run must not duplicate

  const reelComments = await Comment.find({ reel: reelId }).sort({ createdAt: 1 }).lean();
  assert.deepEqual(reelComments.map((c) => c.content), ['old reel comment', 'another', 'made after deploy']);
  assert.equal(String(reelComments[0]._id), String(c1), 'embedded _id kept');
  assert.equal(reelComments[0].createdAt.toISOString(), t0.toISOString());
  assert.equal(await Comment.countDocuments({ post: postId }), 1);

  const reelDoc = await Reel.collection.findOne({ _id: reelId });
  assert.equal(reelDoc.commentsCount, 3);
  assert.equal(reelDoc.comments.length, 2, 'embedded array kept without --drop-embedded');

  // Copied comments are served by the normal endpoint.
  const r = await api('GET', `/api/v1/reels/${reelId}/comments`, { token: sign(a.id) });
  assert.deepEqual(r.json.data.map((c) => c.text), ['old reel comment', 'another', 'made after deploy']);

  await runMigration('--drop-embedded');
  assert.equal((await Reel.collection.findOne({ _id: reelId })).comments, undefined);
  assert.equal((await Post.collection.findOne({ _id: postId })).comments, undefined);
  assert.equal(await Comment.countDocuments({ reel: reelId }), 3, 'nothing lost on drop');
});
