/**
 * The media Lambdas (lambdas/) and the backend must agree on which keys
 * are uploads and which are derived files: the backend deletes the derived
 * files with the post (utils/s3Media.js derivedKeys), and the Lambdas must
 * never treat their own output as a new upload.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { s3Objects, originalUpload, forEachObject } = require('../lambdas/events');
const { derivedKeys } = require('../src/utils/s3Media');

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
