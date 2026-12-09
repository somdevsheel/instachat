/**
 * The media Lambdas (lambdas/) and the backend must agree on which keys
 * are uploads and which are derived files: the backend deletes the derived
 * files with the post (utils/s3Media.js derivedKeys), and the Lambdas must
 * never treat their own output as a new upload.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { s3Objects, originalUpload, reelUpload, forEachObject } = require('../lambdas/events');
const { buildJob } = require('../lambdas/reelTranscoder');
const { derivedKeys, reelHlsPrefix, reelHlsKey } = require('../src/utils/s3Media');

test('uploads are recognised; every derived key is not', () => {
  const uploads = ['users/u1/posts/images/abc-123.jpg', 'users/u1/posts/videos/clip.mp4'];
  for (const key of uploads) {
    assert.ok(originalUpload(key), key);
    for (const derived of derivedKeys(key)) assert.equal(originalUpload(derived), null, derived);
  }
  assert.deepEqual(originalUpload('users/u1/posts/images/abc-123.jpg'), {
    userId: 'u1',
    kind: 'images',
    name: 'abc-123',
  });
  for (const other of ['users/u1/reels/r.mp4', 'users/u1/profile/p.jpg', 'posts/images/x.jpg', undefined]) {
    assert.equal(originalUpload(other), null, String(other));
  }
});

test('both S3 notification and EventBridge events are read', () => {
  assert.deepEqual(
    s3Objects({ Records: [{ s3: { bucket: { name: 'b' }, object: { key: 'users/u1/posts/images/a+b%281%29.jpg' } } }] }),
    [{ bucket: 'b', key: 'users/u1/posts/images/a b(1).jpg' }]
  );
  assert.deepEqual(s3Objects({ detail: { bucket: { name: 'b' }, object: { key: 'users/u1/x.jpg' } } }), [
    { bucket: 'b', key: 'users/u1/x.jpg' },
  ]);
  assert.deepEqual(s3Objects({}), []);
});

test('a failed object does not stop the others and fails the invocation', async () => {
  const done = [];
  const event = {
    Records: ['a', 'bad', 'c'].map((k) => ({ s3: { bucket: { name: 'b' }, object: { key: k } } })),
  };
  const origError = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      forEachObject(event, async ({ key }) => {
        if (key === 'bad') throw new Error('boom');
        done.push(key);
      }),
      /bad/
    );
  } finally {
    console.error = origError;
  }
  assert.deepEqual(done, ['a', 'c']);
});

test('reel HLS: the Lambda writes exactly where the API points players and deletes from', () => {
  const key = 'users/u1/reels/1700000000-abc123.mp4';
  assert.equal(reelUpload(key).hlsPrefix, reelHlsPrefix(key));
  assert.equal(reelHlsPrefix(key), 'users/u1/reels/hls/1700000000-abc123/');

  const job = buildJob({ bucket: 'media', key, roleArn: 'arn:role', queueArn: 'arn:queue' });
  const hls = job.Settings.OutputGroups[0].OutputGroupSettings.HlsGroupSettings;
  // MediaConvert names the master playlist <destination>.m3u8.
  assert.equal(`${hls.Destination}.m3u8`, `s3://media/${reelHlsKey(key)}`);
  assert.equal(job.Settings.Inputs[0].FileInput, `s3://media/${key}`);
  assert.deepEqual(job.UserMetadata, { app: 'instachat', videoKey: key });
  assert.equal(job.Role, 'arn:role');
  assert.equal(job.Queue, 'arn:queue');
  assert.deepEqual(
    job.Settings.OutputGroups[0].Outputs.map((o) => o.VideoDescription.Width),
    [1080, 720, 480]
  );
  assert.equal(job.ClientRequestToken, buildJob({ bucket: 'media', key, roleArn: 'r' }).ClientRequestToken);
});

test('reel HLS: only reel uploads start a job (never the stream it writes)', () => {
  for (const key of ['users/u1/reels/a.mp4', 'users/u1/reels/a.quicktime', 'users/u1/reels/a.x-matroska']) {
    assert.ok(reelUpload(key), key);
  }
  for (const key of [
    'users/u1/reels/hls/a/index.m3u8',
    'users/u1/reels/hls/a/index_720_00001.ts',
    'users/u1/posts/videos/a.mp4',
    'users/u1/reels/a',
  ]) {
    assert.equal(reelUpload(key), null, key);
    assert.equal(reelHlsPrefix(key), null, key);
  }
  assert.throws(() => buildJob({ bucket: 'b', key: 'users/u1/reels/hls/a/index.m3u8' }));
});
