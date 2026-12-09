/**
 * ======================================================
 * EVERYDAY ACTIONS (fix.md item 30)
 * ======================================================
 * Edit a caption, delete or report a comment, react to and reply to
 * messages, and unsend.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Reel = require('../src/models/Reel');
const Comment = require('../src/models/Comment');
const Message = require('../src/models/message.model');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name) =>
  User.create({ name, username: name, email: `${name}@actions.dev`, password: 'password123', isVerified: true });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['ana', 'ben', 'cal']) {
    u[name] = await mkUser(`a_${name}`);
    t[name] = sign(u[name].id);
  }
});

after(async () => {
  await ctx.stop();
});

/* ---------------- posts ---------------- */

test('the owner can edit a caption; hashtags follow it and the post shows as edited', async () => {
  const post = await Post.create({ user: u.ana._id, caption: 'old #beach', hashtags: ['beach'], media: { type: 'image', originalKey: 'k', variants: { original: 'x' } } });
  const r = await api('PATCH', `/api/v1/feed/posts/${post.id}`, { token: t.ana, body: { caption: '  new #Sunset  ' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.caption, 'new #Sunset');
  assert.ok(r.json.data.editedAt);
  assert.equal(r.json.data.likes, undefined);
  const stored = await Post.findById(post.id).lean();
  assert.deepEqual(stored.hashtags, ['sunset']);

  assert.equal((await api('PATCH', `/api/v1/feed/posts/${post.id}`, { token: t.ben, body: { caption: 'mine now' } })).status, 403);
  assert.equal((await api('PATCH', `/api/v1/feed/posts/${post.id}`, { token: t.ana, body: { caption: 'x'.repeat(2201) } })).status, 400);
  assert.equal((await api('PATCH', `/api/v1/feed/posts/${post.id}`, { token: t.ana, body: {} })).status, 400);

  // A media post may lose its caption; a text-only post may not.
  assert.equal((await api('PATCH', `/api/v1/feed/posts/${post.id}`, { token: t.ana, body: { caption: '' } })).status, 200);
  const textPost = await Post.create({ user: u.ana._id, caption: 'just words' });
  assert.equal((await api('PATCH', `/api/v1/feed/posts/${textPost.id}`, { token: t.ana, body: { caption: ' ' } })).status, 400);
});

/* ---------------- comments ---------------- */

test('a comment can be deleted by its author or the post owner, with its replies, and the count follows', async () => {
  const post = await Post.create({ user: u.ana._id, caption: 'talk' });
  const add = async (token, text, replyTo) =>
    (await api('POST', `/api/v1/feed/posts/${post.id}/comments`, { token, body: { text, ...(replyTo ? { replyTo } : {}) } })).json.data;

  const benComment = await add(t.ben, 'from ben');
  await add(t.cal, 'reply 1', benComment._id);
  await add(t.ana, 'reply 2', benComment._id);
  const calComment = await add(t.cal, 'from cal');
  assert.equal((await Post.findById(post.id).lean()).commentsCount, 4);

  // Cal can't delete Ben's comment; Ben can.
  assert.equal((await api('DELETE', `/api/v1/feed/comments/${benComment._id}`, { token: t.cal })).status, 403);
  const del = await api('DELETE', `/api/v1/feed/comments/${benComment._id}`, { token: t.ben });
  assert.equal(del.status, 200);
  assert.equal(del.json.data.deleted, 3, 'the comment and both replies');
  assert.equal((await Post.findById(post.id).lean()).commentsCount, 1);

  // Ana owns the post, so she can remove Cal's comment.
  assert.equal((await api('DELETE', `/api/v1/feed/comments/${calComment._id}`, { token: t.ana })).status, 200);
  assert.equal((await Post.findById(post.id).lean()).commentsCount, 0);
  assert.equal(await Comment.countDocuments({ post: post._id }), 0);
  assert.equal((await api('DELETE', `/api/v1/feed/comments/${calComment._id}`, { token: t.ana })).status, 404);
});

test('reel comments are deleted through the same endpoint', async () => {
  const reel = await Reel.create({ user: u.ana._id, videoKey: 'k', videoUrl: 'x' });
  const c = await api('POST', `/api/v1/reels/${reel.id}/comments`, { token: t.ben, body: { text: 'nice' } });
  assert.equal((await Reel.findById(reel.id).lean()).commentsCount, 1);
  const id = c.json.data._id;
  assert.equal((await api('DELETE', `/api/v1/feed/comments/${id}`, { token: t.ben })).status, 200);
  assert.equal((await Reel.findById(reel.id).lean()).commentsCount, 0);
});

test('comments can be reported, once per open report', async () => {
  const post = await Post.create({ user: u.ana._id, caption: 'r' });
  const c = await api('POST', `/api/v1/feed/posts/${post.id}/comments`, { token: t.ben, body: { text: 'rude' } });
  const report = () =>
    api('POST', '/api/v1/reports', { token: t.cal, body: { targetType: 'comment', targetId: c.json.data._id, reason: 'harassment' } });
  const first = await report();
  assert.equal(first.status, 201);
  assert.equal(first.json.data.targetUser, u.ben.id);
  assert.equal((await report()).json.message, 'You have already reported this');
});

/* ---------------- messages ---------------- */

const openChat = async () => (await api('GET', `/api/v1/chats/with/${u.ben.id}`, { token: t.ana })).json.data._id;
const send = (token, body) => api('POST', '/api/v1/chats/message', { token, body });

test('reactions: one per person, replaceable, removable; only participants, only allowed emoji', async () => {
  const chatId = await openChat();
  const m = (await send(t.ana, { chatId, receiverId: u.ben.id, text: 'hello' })).json.data;
  const react = (token, emoji) => api('PUT', `/api/v1/chats/message/${m._id}/reaction`, { token, body: { emoji } });

  assert.deepEqual((await react(t.ben, '❤️')).json.data.reactions, [{ user: u.ben.id, emoji: '❤️' }]);
  await react(t.ana, '😂');
  const replaced = await react(t.ben, '👍');
  assert.deepEqual(
    replaced.json.data.reactions.map((r) => [r.user, r.emoji]).sort(),
    [[u.ana.id, '😂'], [u.ben.id, '👍']].sort()
  );
  assert.deepEqual((await react(t.ben, null)).json.data.reactions, [{ user: u.ana.id, emoji: '😂' }]);

  assert.equal((await react(t.ben, '🍕')).status, 400);
  assert.equal((await react(t.cal, '❤️')).status, 404, 'not in the chat');

  const history = await api('GET', `/api/v1/chats/${chatId}`, { token: t.ben });
  assert.deepEqual(history.json.data.find((x) => x._id === m._id).reactions, [{ user: u.ana.id, emoji: '😂' }]);
});

test('replies quote the original; only messages in the same chat; an unsent original shows as unavailable', async () => {
  const chatId = await openChat();
  const original = (await send(t.ben, { chatId, receiverId: u.ana.id, text: 'lunch?' })).json.data;

  const reply = await send(t.ana, { chatId, receiverId: u.ben.id, text: 'yes!', replyTo: original._id });
  assert.equal(reply.status, 201);
  assert.equal(reply.json.data.replyTo.text, 'lunch?');
  assert.equal(reply.json.data.replyTo.sender.username, 'a_ben');

  // A message from another chat can't be quoted.
  const otherChat = (await api('GET', `/api/v1/chats/with/${u.cal.id}`, { token: t.ana })).json.data._id;
  const elsewhere = (await send(t.ana, { chatId: otherChat, receiverId: u.cal.id, text: 'secret' })).json.data;
  assert.equal((await send(t.ben, { chatId, receiverId: u.ana.id, text: 'x', replyTo: elsewhere._id })).status, 400);
  assert.equal((await send(t.ben, { chatId, receiverId: u.ana.id, text: 'x', replyTo: 'nope' })).status, 400);

  // Ben unsends the original: the quote keeps no text.
  await api('PUT', `/api/v1/chats/message/${original._id}/reaction`, { token: t.ana, body: { emoji: '❤️' } });
  const unsend = await api('POST', `/api/v1/chats/message/${original._id}/delete`, { token: t.ben, body: { mode: 'everyone' } });
  assert.equal(unsend.status, 200);
  const stored = await Message.findById(original._id).lean();
  assert.deepEqual(stored.reactions, [], 'reactions go with it');

  const history = await api('GET', `/api/v1/chats/${chatId}`, { token: t.ana });
  const quoted = history.json.data.find((x) => x._id === reply.json.data._id).replyTo;
  assert.equal(quoted.deletedForEveryone, true);
  assert.equal(quoted.text, '');
  assert.equal(history.json.data.some((x) => x._id === original._id), false);

  // And it can no longer be replied to or reacted to.
  assert.equal((await send(t.ana, { chatId, receiverId: u.ben.id, text: 'x', replyTo: original._id })).status, 400);
  assert.equal(
    (await api('PUT', `/api/v1/chats/message/${original._id}/reaction`, { token: t.ana, body: { emoji: '❤️' } })).status,
    404
  );
});
