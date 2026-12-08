/**
 * ======================================================
 * LIKES AND SAVES (Like / Save collections)
 * ======================================================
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
const Like = require('../src/models/like.model');
const Save = require('../src/models/save.model');

let ctx, api, sign;
let n = 0;

const mkUser = () => {
  n += 1;
  return User.create({
    name: `en${n}`,
    username: `en${n}`,
    email: `en${n}@engagement.dev`,
    password: 'password123',
    isVerified: true,
  });
};

const SCRIPT = path.join(__dirname, '../src/scripts/migrateLikesAndSaves.js');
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
  await Promise.all([Like.init(), Save.init()]);
});

after(async () => {
  await ctx.stop();
});

test('reel likes: toggle, per-viewer isLiked, and rapid taps keep the count right', async () => {
  const owner = await mkUser();
  const fan = await mkUser();
  const reel = await Reel.create({ user: owner._id, videoKey: 'k', videoUrl: 'x' });
  const like = () => api('PUT', `/api/v1/reels/${reel.id}/like`, { token: sign(fan.id) });

  assert.deepEqual((await like()).json.data, { liked: true, likesCount: 1 });
  const seen = await api('GET', `/api/v1/reels/${reel.id}`, { token: sign(fan.id) });
  assert.equal(seen.json.data.isLiked, true);
  assert.equal(seen.json.data.likes, undefined);
  assert.equal((await api('GET', `/api/v1/reels/${reel.id}`, { token: sign(owner.id) })).json.data.isLiked, false);

  assert.deepEqual((await like()).json.data, { liked: false, likesCount: 0 });

  await Promise.all([like(), like(), like(), like(), like()]);
  const stored = await Reel.findById(reel.id).lean();
  assert.equal(stored.likesCount, await Like.countDocuments({ target: reel._id }));
  assert.ok(stored.likesCount >= 0 && stored.likesCount <= 1);
});

test('liking a missing reel is a 404 and leaves no row behind', async () => {
  const fan = await mkUser();
  const r = await api('PUT', `/api/v1/reels/${new mongoose.Types.ObjectId()}/like`, { token: sign(fan.id) });
  assert.equal(r.status, 404);
  assert.equal(await Like.countDocuments({ user: fan._id }), 0);
});

test('saves toggle, show as isSaved, and list most recently saved first', async () => {
  const owner = await mkUser();
  const me = await mkUser();
  const token = sign(me.id);
  const older = await Post.create({ user: owner._id, caption: 'older', createdAt: new Date(Date.now() - 60000) });
  const newer = await Post.create({ user: owner._id, caption: 'newer' });

  // Save the newer post first, then the older one.
  assert.equal((await api('PUT', `/api/v1/feed/posts/${newer.id}/save`, { token })).json.data.saved, true);
  assert.equal((await api('PUT', `/api/v1/feed/posts/${older.id}/save`, { token })).json.data.saved, true);

  const saved = await api('GET', '/api/v1/feed/saved', { token });
  assert.deepEqual(saved.json.data.map((p) => p.caption), ['older', 'newer'], 'order of saving, not posting');
  assert.ok(saved.json.data.every((p) => p.isSaved === true));

  const feed = await api('GET', '/api/v1/feed?limit=50', { token });
  assert.equal(feed.json.data.find((p) => p._id === older.id).isSaved, true);

  assert.equal((await api('PUT', `/api/v1/feed/posts/${older.id}/save`, { token })).json.data.saved, false);
  assert.deepEqual((await api('GET', '/api/v1/feed/saved', { token })).json.data.map((p) => p.caption), ['newer']);

  const reel = await Reel.create({ user: owner._id, videoKey: 'k', videoUrl: 'x' });
  assert.equal((await api('PUT', `/api/v1/reels/${reel.id}/save`, { token })).json.data.saved, true);
  const savedReels = await api('GET', '/api/v1/reels/saved', { token });
  assert.deepEqual(savedReels.json.data.map((r) => r._id), [reel.id]);
  assert.equal(savedReels.json.data[0].isSaved, true);
});

test('migration copies likes and saves once, recounts, keeps order, then drops on request', async () => {
  const owner = await mkUser();
  const a = await mkUser();
  const b = await mkUser();
  const postId = new mongoose.Types.ObjectId();
  const reelId = new mongoose.Types.ObjectId();
  const otherPostId = new mongoose.Types.ObjectId();

  // Old-style documents, written raw: the arrays are no longer in the schemas.
  await Post.collection.insertMany([
    { _id: postId, user: owner._id, caption: 'liked', likes: [a._id, b._id, a._id], likesCount: 7 },
    { _id: otherPostId, user: owner._id, caption: 'other', likesCount: 0 },
  ]);
  await Reel.collection.insertOne({ _id: reelId, user: owner._id, videoKey: 'k', videoUrl: 'x', likes: [b._id], likesCount: 1 });
  await User.collection.updateOne(
    { _id: a._id },
    { $set: { savedPosts: [otherPostId, postId], savedReels: [reelId] } }
  );
  // A like made through the new code before the migration ran.
  await Like.create({ user: owner._id, target: postId, kind: 'Post' });

  await runMigration('--dry-run');
  assert.equal(await Like.countDocuments({ target: postId }), 1, 'dry run writes nothing');

  await runMigration();
  await runMigration(); // re-run must not duplicate

  assert.equal(await Like.countDocuments({ target: postId }), 3, 'a, b (deduplicated) and the new like');
  assert.equal((await Post.collection.findOne({ _id: postId })).likesCount, 3, 'recounted');
  assert.equal(await Like.countDocuments({ target: reelId, kind: 'Reel' }), 1);
  assert.ok((await Post.collection.findOne({ _id: postId })).likes, 'arrays kept without --drop-embedded');

  // Saved order survives: postId was saved after otherPostId.
  const saved = await api('GET', '/api/v1/feed/saved', { token: sign(a.id) });
  assert.deepEqual(saved.json.data.map((p) => p._id), [String(postId), String(otherPostId)]);
  const liked = await api('GET', `/api/v1/feed/posts/${postId}`, { token: sign(b.id) });
  assert.equal(liked.json.data.isLiked, true);

  await runMigration('--drop-embedded');
  assert.equal((await Post.collection.findOne({ _id: postId })).likes, undefined);
  assert.equal((await Reel.collection.findOne({ _id: reelId })).likes, undefined);
  const userDoc = await User.collection.findOne({ _id: a._id });
  assert.equal(userDoc.savedPosts, undefined);
  assert.equal(await Save.countDocuments({ user: a._id }), 3, 'nothing lost on drop');
});
