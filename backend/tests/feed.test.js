/**
 * ======================================================
 * FEED TESTS
 * ======================================================
 * Cursor pagination (feed + chat history), like toggling under
 * concurrency, unbounded ?limit=, and that per-user like lists never
 * reach clients.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Chat = require('../src/models/chat.model');
const Message = require('../src/models/message.model');
const Reel = require('../src/models/Reel');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name) =>
  User.create({
    name,
    username: name,
    email: `${name}@feed.dev`,
    password: 'password123',
    isVerified: true,
  });

const mkPost = (user, i, createdAt) =>
  Post.create({
    user: user._id,
    caption: `post ${i}`,
    media: { type: 'image', originalKey: `k${i}`, variants: { original: `u${i}` } },
    createdAt,
  });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['fa', 'fb']) {
    u[name] = await mkUser(name);
    t[name] = sign(u[name].id);
  }
});

after(async () => {
  await ctx.stop();
});

test('feed pages with a cursor: no repeats, no gaps, stable when new posts arrive', async () => {
  await Post.deleteMany({});
  // 25 posts, several sharing a timestamp to exercise the _id tiebreak.
  const base = Date.now() - 100000;
  for (let i = 0; i < 25; i++) {
    await mkPost(u.fa, i, new Date(base + Math.floor(i / 3) * 1000));
  }

  const seen = [];
  let cursor = null;
  let pages = 0;
  do {
    const qs = new URLSearchParams({ limit: '10', ...(cursor ? { before: cursor } : {}) });
    const r = await api('GET', `/api/v1/feed?${qs}`, { token: t.fb });
    assert.equal(r.status, 200);
    seen.push(...r.json.data.map((p) => p.caption));
    cursor = r.json.nextCursor;
    assert.equal(r.json.hasMore, cursor !== null);
    pages++;

    // A post published mid-scroll must not shift later pages.
    if (pages === 1) await mkPost(u.fa, 'new', new Date());
  } while (cursor && pages < 10);

  assert.equal(pages, 3);
  assert.equal(seen.length, 25, 'every original post exactly once');
  assert.equal(new Set(seen).size, 25, 'no duplicates');
  assert.ok(!seen.includes('post new'));
});

test('a malformed cursor is ignored rather than erroring', async () => {
  const r = await api('GET', '/api/v1/feed?before=%7B%22%24gt%22%3A1%7D', { token: t.fb });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.data));
});

test('feed and post responses never include the likers list', async () => {
  await Post.deleteMany({});
  const post = await mkPost(u.fa, 'liked', new Date());
  await api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: t.fb });

  const feed = await api('GET', '/api/v1/feed', { token: t.fb });
  const item = feed.json.data.find((p) => p._id === post.id);
  assert.equal(item.likes, undefined);
  assert.equal(item.isLiked, true);
  assert.equal(item.likesCount, 1);

  const single = await api('GET', `/api/v1/feed/posts/${post.id}`, { token: t.fa });
  assert.equal(single.json.data.likes, undefined);
  assert.equal(single.json.data.isLiked, false, 'per viewer');

  const own = await api('GET', `/api/v1/feed/posts/user/${u.fa.id}`, { token: t.fb });
  assert.ok(own.json.data.every((p) => p.likes === undefined));
});

test('concurrent likes from different users are all counted', async () => {
  const post = await mkPost(u.fa, 'race', new Date());
  const likers = [];
  for (let i = 0; i < 8; i++) likers.push(await mkUser(`racer${i}`));

  await Promise.all(
    likers.map((l) => api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: sign(l.id) }))
  );

  const stored = await Post.findById(post.id).lean();
  assert.equal(stored.likesCount, 8);
  assert.equal(stored.likes.length, 8);
});

test('like then unlike returns to zero and never goes negative', async () => {
  const post = await mkPost(u.fa, 'toggle', new Date());
  const like = () => api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: t.fb });

  assert.equal((await like()).json.data.likesCount, 1);
  assert.equal((await like()).json.data.likesCount, 0);

  // Rapid double-taps: whatever order they land in, count matches list.
  await Promise.all([like(), like(), like()]);
  const stored = await Post.findById(post.id).lean();
  assert.equal(stored.likesCount, stored.likes.length);
  assert.ok(stored.likesCount >= 0);
});

test('chat history pages newest-first, each page in display order', async () => {
  const dm = await Chat.create({ participants: [u.fa._id, u.fb._id], isGroup: false });
  const base = Date.now() - 1000000;
  await Message.insertMany(
    Array.from({ length: 75 }, (_, i) => ({
      chat: dm._id,
      sender: u.fa._id,
      receiver: u.fb._id,
      text: `m${i}`,
      // pairs share a timestamp to exercise the _id tiebreak
      createdAt: new Date(base + Math.floor(i / 2) * 1000),
    }))
  );

  const first = await api('GET', `/api/v1/chats/${dm.id}`, { token: t.fb });
  assert.equal(first.status, 200);
  assert.equal(first.json.data.length, 30, 'default page size');
  assert.equal(first.json.data.at(-1).text, 'm74', 'newest message last');
  assert.equal(first.json.hasMore, true);

  const all = [...first.json.data];
  let cursor = first.json.nextCursor;
  while (cursor) {
    const r = await api('GET', `/api/v1/chats/${dm.id}?before=${cursor}`, { token: t.fb });
    all.unshift(...r.json.data);
    cursor = r.json.nextCursor;
  }
  assert.deepEqual(
    all.map((m) => m.text),
    Array.from({ length: 75 }, (_, i) => `m${i}`)
  );

  const big = await api('GET', `/api/v1/chats/${dm.id}?limit=100000`, { token: t.fb });
  assert.equal(big.json.data.length, 75, 'capped at 100, chat has 75');
});

test('list endpoints cap ?limit= and tolerate bad ?page=', async () => {
  const notifs = await api('GET', '/api/v1/notifications?limit=100000&page=-5', { token: t.fb });
  assert.equal(notifs.status, 200);
  const reels = await api('GET', '/api/v1/reels/feed?limit=100000&page=-5', { token: t.fb });
  assert.equal(reels.status, 200);
  assert.ok(reels.json.data.length <= 30);
});

test('reel views count once per user, however often the endpoint is hit', async () => {
  const reel = await Reel.create({ user: u.fa._id, videoKey: 'k', videoUrl: 'x', caption: 'views' });
  const view = (tok) => api('PUT', `/api/v1/reels/${reel.id}/view`, { token: tok });

  for (let i = 0; i < 5; i++) await view(t.fb);
  assert.equal((await view(t.fb)).json.data.viewsCount, 1);

  assert.equal((await view(t.fa)).json.data.viewsCount, 2, 'a different viewer counts');
  assert.equal((await Reel.findById(reel.id).lean()).viewsCount, 2);
});
