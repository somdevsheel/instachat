/**
 * IMAGE_VARIANTS=on: new posts store the URLs of the resized copies the
 * imageProcessor Lambda writes (fix.md item 48); off by default.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');

let ctx, api, sign;

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
});

after(async () => {
  delete process.env.IMAGE_VARIANTS;
  await ctx.stop();
});

test('post media gets thumbnail/medium URLs only when IMAGE_VARIANTS=on', async () => {
  const u = await User.create({ name: 'iv', username: 'iv_user', email: 'iv@variants.dev', password: 'password123', isVerified: true });
  const token = sign(u.id);
  const post = (type, file) =>
    api('POST', '/api/v1/feed/posts', {
      token,
      body: { media: { type, originalKey: `users/${u.id}/posts/${type === 'image' ? 'images' : 'videos'}/${file}` } },
    });

  delete process.env.IMAGE_VARIANTS;
  const plain = await post('image', 'a.jpg');
  assert.equal(plain.status, 201);
  const v0 = plain.json.data.media.variants;
  assert.ok(v0.original.endsWith(`users/${u.id}/posts/images/a.jpg`));
  assert.ok(!v0.thumbnail);
  assert.ok(!v0.medium);

  process.env.IMAGE_VARIANTS = 'on';
  const img = (await post('image', 'b.png')).json.data.media.variants;
  assert.ok(img.thumbnail.endsWith(`users/${u.id}/posts/images/thumbnail/b.webp`));
  assert.ok(img.medium.endsWith(`users/${u.id}/posts/images/medium/b.webp`));

  const vid = (await post('video', 'c.mp4')).json.data.media.variants;
  assert.ok(vid.thumbnail.endsWith(`users/${u.id}/posts/videos/thumbnails/c.jpg`));
  assert.ok(!vid.medium);
});
