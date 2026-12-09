/**
 * ======================================================
 * REEL STREAMING (HLS from MediaConvert)
 * ======================================================
 * The media webhook, picking up a stream that finished before the reel
 * was created, and cleaning up the HLS folder when a reel goes.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const s3Client = require('../src/config/s3Client');
const User = require('../src/models/user.model');
const Reel = require('../src/models/Reel');
const MediaTranscode = require('../src/models/mediaTranscode.model');

const SECRET = 'test-media-webhook-secret-0123456789abcdef';
let ctx, api, sign, owner, token;
const s3Deleted = [];
const s3Listed = [];
// Pretend each reel's HLS folder holds a master playlist and one segment.
const fakeFolder = (prefix) => [`${prefix}index.m3u8`, `${prefix}index_720_00001.ts`];

const event = (videoKey, status = 'COMPLETE', extra = {}) => ({
  source: 'aws.mediaconvert',
  'detail-type': 'MediaConvert Job State Change',
  detail: { status, jobId: 'job-1', userMetadata: { videoKey, app: 'instachat' }, ...extra },
});
const send = (body, key = SECRET) =>
  api('POST', '/api/v1/internal/media-events', { body, headers: { 'X-Media-Webhook-Key': key } });
const reelKey = (name) => `users/${owner.id}/reels/${name}.mp4`;

before(async () => {
  process.env.MEDIA_WEBHOOK_SECRET = SECRET;
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  s3Client.send = async (cmd) => {
    const name = cmd.constructor.name;
    if (name === 'ListObjectsV2Command') {
      s3Listed.push(cmd.input.Prefix);
      return { Contents: fakeFolder(cmd.input.Prefix).map((Key) => ({ Key })), IsTruncated: false };
    }
    if (name === 'DeleteObjectsCommand') s3Deleted.push(...cmd.input.Delete.Objects.map((o) => o.Key));
    return {};
  };
  owner = await User.create({
    name: 'streamer',
    username: 'streamer',
    email: 'streamer@stream.dev',
    password: 'password123',
    isVerified: true,
  });
  token = sign(owner.id);
});

after(async () => {
  delete process.env.MEDIA_WEBHOOK_SECRET;
  await ctx.stop();
});

test('the webhook needs the shared secret, and is off without one', async () => {
  const key = reelKey('auth');
  assert.equal((await send(event(key), 'wrong')).status, 401);
  assert.equal((await send(event(key), '')).status, 401);

  delete process.env.MEDIA_WEBHOOK_SECRET;
  assert.equal((await send(event(key))).status, 404);
  process.env.MEDIA_WEBHOOK_SECRET = SECRET;

  assert.equal(await MediaTranscode.countDocuments({ videoKey: key }), 0);
});

test('a finished job gives the reel its HLS URL; the feed returns it next to the MP4', async () => {
  const key = reelKey('done');
  const created = await api('POST', '/api/v1/reels', { token, body: { videoKey: key, caption: 'hls' } });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.hlsUrl, undefined, 'not transcoded yet');

  assert.equal((await send(event(key))).status, 200);
  const expected = `${process.env.CDN_BASE_URL}/users/${owner.id}/reels/hls/done/index.m3u8`;

  const one = await api('GET', `/api/v1/reels/${created.json.data._id}`, { token });
  assert.equal(one.json.data.hlsUrl, expected);
  assert.ok(one.json.data.videoUrl.endsWith(key), 'MP4 kept for older apps and as a fallback');

  const feed = await api('GET', '/api/v1/reels/feed', { token });
  assert.equal(feed.json.data.find((r) => r._id === created.json.data._id).hlsUrl, expected);

  // Delivered twice (EventBridge retries): same result.
  assert.equal((await send(event(key))).status, 200);
  assert.equal(await MediaTranscode.countDocuments({ videoKey: key }), 1);
});

test('a job that finishes before the reel is posted is picked up when it is', async () => {
  const key = reelKey('early');
  await send(event(key));
  const created = await api('POST', '/api/v1/reels', { token, body: { videoKey: key } });
  assert.match(created.json.data.hlsUrl, /\/reels\/hls\/early\/index\.m3u8$/);
});

test('a failed job is recorded and the reel keeps its MP4; a late error never undoes a stream', async () => {
  const key = reelKey('bad');
  const created = await api('POST', '/api/v1/reels', { token, body: { videoKey: key } });
  assert.equal((await send(event(key, 'ERROR', { errorMessage: 'no video stream' }))).status, 200);
  const t = await MediaTranscode.findOne({ videoKey: key }).lean();
  assert.equal(t.status, 'failed');
  assert.equal(t.error, 'no video stream');
  assert.equal((await Reel.findById(created.json.data._id).lean()).hlsUrl, undefined);

  // A retried job succeeds, then a stale ERROR arrives.
  await send(event(key));
  await send(event(key, 'ERROR', { errorMessage: 'stale' }));
  assert.equal((await MediaTranscode.findOne({ videoKey: key }).lean()).status, 'ready');
  assert.ok((await Reel.findById(created.json.data._id).lean()).hlsUrl);
});

test('unrelated or malformed events are acknowledged and ignored', async () => {
  const before = await MediaTranscode.countDocuments();
  for (const body of [
    event(reelKey('p'), 'PROGRESSING'),
    { ...event(reelKey('x')), source: 'aws.s3' },
    event('users/someone/posts/videos/v.mp4'),
    event(`users/${owner.id}/reels/hls/x/index.m3u8`),
    event('../../etc/passwd'),
    {},
  ]) {
    const r = await send(body);
    assert.equal(r.status, 202, JSON.stringify(body));
  }
  assert.equal(await MediaTranscode.countDocuments(), before);
});

test('deleting a reel removes its HLS folder and transcode record', async () => {
  const key = reelKey('gone');
  await send(event(key));
  const created = await api('POST', '/api/v1/reels', { token, body: { videoKey: key } });
  s3Deleted.length = 0;
  s3Listed.length = 0;

  const del = await api('DELETE', `/api/v1/reels/${created.json.data._id}`, { token });
  assert.equal(del.status, 200);

  const prefix = `users/${owner.id}/reels/hls/gone/`;
  assert.deepEqual(s3Listed, [prefix]);
  for (const k of [key, ...fakeFolder(prefix)]) assert.ok(s3Deleted.includes(k), k);
  assert.equal(await MediaTranscode.countDocuments({ videoKey: key }), 0);
});
