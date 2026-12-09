/**
 * Shared by imageProcessor and videoProcessor.
 *
 * s3Objects(event): the { bucket, key } pairs in an invocation, from either
 *   - an S3 event notification ({ Records: [{ s3: ... }] }; keys arrive
 *     URL-encoded with '+' for spaces), or
 *   - an EventBridge "Object Created" event from S3 ({ detail: ... }),
 *     which is how template.yaml wires them.
 *
 * reelUpload(key): { userId, name, hlsPrefix } for a reel video the app
 *   uploaded (users/U/reels/F.ext), null for anything else, including the
 *   HLS output under users/U/reels/hls/. hlsPrefix must match reelHlsPrefix()
 *   in src/utils/s3Media.js, which the backend uses for the stream's URL and
 *   to delete it.
 *
 * originalUpload(key): { userId, kind, name } when the key is an upload the
 *   app made (users/U/posts/images|videos/F.ext), null for anything else,
 *   including the functions' own output in thumbnail/, medium/ and
 *   thumbnails/. Must stay in step with derivedKeys() in
 *   src/utils/s3Media.js, which deletes those outputs with the post.
 */
const ORIGINAL = /^users\/([^/]+)\/posts\/(images|videos)\/([^/]+)\.[^./]+$/;
const REEL = /^users\/([^/]+)\/reels\/([^/]+)\.[^./]+$/;

const s3Objects = (event = {}) => {
  if (Array.isArray(event.Records)) {
    return event.Records.filter((r) => r.s3).map((r) => ({
      bucket: r.s3.bucket.name,
      key: decodeURIComponent(r.s3.object.key.replace(/\+/g, ' ')),
    }));
  }
  if (event.detail?.bucket?.name && event.detail?.object?.key) {
    return [{ bucket: event.detail.bucket.name, key: event.detail.object.key }];
  }
  return [];
};

const originalUpload = (key) => {
  const m = typeof key === 'string' && key.match(ORIGINAL);
  return m ? { userId: m[1], kind: m[2], name: m[3] } : null;
};

const reelUpload = (key) => {
  const m = typeof key === 'string' && key.match(REEL);
  return m ? { userId: m[1], name: m[2], hlsPrefix: `users/${m[1]}/reels/hls/${m[2]}/` } : null;
};

/**
 * Run `work` for each object. Failures are logged and, once every object
 * has been tried, rethrown so Lambda retries the event and finally sends
 * it to the dead-letter queue. Retrying is safe: outputs are overwritten.
 */
const forEachObject = async (event, work) => {
  const failed = [];
  for (const obj of s3Objects(event)) {
    try {
      await work(obj);
    } catch (err) {
      console.error(`Processing failed for s3://${obj.bucket}/${obj.key}:`, err);
      failed.push(obj.key);
    }
  }
  if (failed.length) throw new Error(`Failed to process: ${failed.join(', ')}`);
  return { processed: true };
};

module.exports = { s3Objects, originalUpload, reelUpload, forEachObject };
