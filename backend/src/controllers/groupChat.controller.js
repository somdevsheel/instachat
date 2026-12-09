/**
 * ======================================================
 * GROUP CHATS
 * ======================================================
 * Messages, reactions, read receipts and deleting go through the normal
 * chat endpoints; these manage the group itself.
 *
 *   POST   /chats/groups                       create  { name?, userIds }
 *   GET    /chats/:chatId/details              the chat with its members
 *   PATCH  /chats/:chatId/group                rename  { name }       admin
 *   POST   /chats/:chatId/members              add     { userIds }    admin
 *   DELETE /chats/:chatId/members/:userId      remove (admin) or leave (self)
 *   PUT    /chats/:chatId/admins/:userId       { admin: true|false }  admin
 *
 * Who can be added: people the adder follows or who follow the adder,
 * and nobody either side has blocked. Every change is posted in the chat
 * as a system message, and members get `group_updated`.
 */
const catchAsync = require('../utils/catchAsync');
const Chat = require('../models/chat.model');
const User = require('../models/user.model');
const graph = require('../services/graph.service');
const groups = require('../services/groupChat.service');

const str = (v) => String(v?._id || v);
const notFound = (res) => res.status(404).json({ success: false, message: 'Chat not found' });
const bad = (res, message) => res.status(400).json({ success: false, message });

const normalizeName = (name) => (typeof name === 'string' ? name.trim().slice(0, 60) : '');

/**
 * Checks the people `adderId` wants to add. Returns { users } (id +
 * username, in the order given) or { error }.
 */
const vetNewMembers = async (adderId, rawIds) => {
  if (!Array.isArray(rawIds)) return { error: 'userIds must be a list' };
  const ids = [...new Set(rawIds.map(String))].filter((id) => id !== adderId);
  if (!ids.length) return { error: 'Add at least one person' };
  if (!ids.every(groups.isObjectId)) return { error: 'Invalid user id' };

  const users = await User.find({ _id: { $in: ids } }).select('_id username').lean();
  if (users.length !== ids.length) return { error: 'Some of these people no longer exist' };

  const blocked = new Set(await graph.getBlockedEitherWayIds(adderId));
  for (const u of users) {
    const id = str(u._id);
    const connected =
      !blocked.has(id) &&
      ((await graph.isFollowing(adderId, id)) || (await graph.isFollowing(id, adderId)));
    if (!connected) {
      return { error: `You can't add ${u.username}`, status: 403 };
    }
  }
  const byId = new Map(users.map((u) => [str(u._id), u]));
  return { users: ids.map((id) => byId.get(id)) };
};

const names = (users) => users.map((u) => u.username).join(', ');

/** The group, if `userId` is in it. */
const loadGroup = async (chatId, userId) => {
  if (!groups.isObjectId(chatId)) return null;
  const chat = await Chat.findOne({ _id: chatId, isGroup: true, participants: userId });
  return chat;
};

const isAdmin = (chat, userId) => chat.admins.some((a) => str(a) === str(userId));

/* ======================================================
   CREATE
====================================================== */
exports.createGroup = catchAsync(async (req, res) => {
  const me = req.user.id;
  const vetted = await vetNewMembers(me, req.body?.userIds);
  if (vetted.error) {
    return res.status(vetted.status || 400).json({ success: false, message: vetted.error });
  }
  if (vetted.users.length < 2) return bad(res, 'A group needs at least two other people');
  if (vetted.users.length + 1 > groups.MAX_GROUP_MEMBERS) {
    return bad(res, `A group can have at most ${groups.MAX_GROUP_MEMBERS} members`);
  }

  const chat = await Chat.create({
    isGroup: true,
    groupName: normalizeName(req.body?.name) || undefined,
    participants: [me, ...vetted.users.map((u) => u._id)],
    admins: [me],
    createdBy: me,
  });

  await groups.postSystemMessage(chat, me, `${req.user.username} created the group`);
  groups.emitGroupUpdated(chat);

  res.status(201).json({ success: true, data: await groups.groupForViewer(chat._id, req.user) });
});

/* ======================================================
   DETAILS (1-to-1 or group)
====================================================== */
exports.getChatDetails = catchAsync(async (req, res) => {
  const { chatId } = req.params;
  if (!groups.isObjectId(chatId)) return notFound(res);
  if (!(await Chat.exists({ _id: chatId, participants: req.user.id }))) return notFound(res);
  res.status(200).json({ success: true, data: await groups.groupForViewer(chatId, req.user) });
});

/* ======================================================
   RENAME
====================================================== */
exports.renameGroup = catchAsync(async (req, res) => {
  const me = req.user.id;
  const chat = await loadGroup(req.params.chatId, me);
  if (!chat) return notFound(res);
  if (!isAdmin(chat, me)) {
    return res.status(403).json({ success: false, message: 'Only admins can rename the group' });
  }
  if (typeof req.body?.name !== 'string') return bad(res, 'name is required');

  const name = normalizeName(req.body.name);
  chat.groupName = name || undefined;
  await chat.save();

  await groups.postSystemMessage(
    chat,
    me,
    name ? `${req.user.username} named the group "${name}"` : `${req.user.username} removed the group name`
  );
  groups.emitGroupUpdated(chat);
  res.status(200).json({ success: true, data: await groups.groupForViewer(chat._id, req.user) });
});

/* ======================================================
   ADD MEMBERS
====================================================== */
exports.addMembers = catchAsync(async (req, res) => {
  const me = req.user.id;
  const chat = await loadGroup(req.params.chatId, me);
  if (!chat) return notFound(res);
  if (!isAdmin(chat, me)) {
    return res.status(403).json({ success: false, message: 'Only admins can add people' });
  }

  const vetted = await vetNewMembers(me, req.body?.userIds);
  if (vetted.error) {
    return res.status(vetted.status || 400).json({ success: false, message: vetted.error });
  }
  const current = new Set(chat.participants.map(str));
  const added = vetted.users.filter((u) => !current.has(str(u._id)));
  if (!added.length) return bad(res, 'They are already in the group');
  if (current.size + added.length > groups.MAX_GROUP_MEMBERS) {
    return bad(res, `A group can have at most ${groups.MAX_GROUP_MEMBERS} members`);
  }

  // New members read from now on (re-added members too).
  const now = new Date();
  const addedIds = new Set(added.map((u) => str(u._id)));
  chat.historyFrom = [
    ...chat.historyFrom.filter((h) => !addedIds.has(str(h.user))),
    ...added.map((u) => ({ user: u._id, at: now })),
  ];
  chat.participants.push(...added.map((u) => u._id));
  await chat.save();

  await groups.postSystemMessage(chat, me, `${req.user.username} added ${names(added)}`);
  groups.emitGroupUpdated(chat);
  res.status(200).json({ success: true, data: await groups.groupForViewer(chat._id, req.user) });
});

/* ======================================================
   REMOVE A MEMBER / LEAVE
====================================================== */
exports.removeMember = catchAsync(async (req, res) => {
  const me = req.user.id;
  const { userId } = req.params;
  const chat = await loadGroup(req.params.chatId, me);
  if (!chat) return notFound(res);

  const leaving = userId === me;
  if (!leaving && !isAdmin(chat, me)) {
    return res.status(403).json({ success: false, message: 'Only admins can remove people' });
  }
  if (!chat.participants.some((p) => str(p) === userId)) {
    return res.status(404).json({ success: false, message: 'Not in this group' });
  }

  const removed = await User.findById(userId).select('username').lean();
  chat.participants = chat.participants.filter((p) => str(p) !== userId);
  chat.admins = chat.admins.filter((a) => str(a) !== userId);
  chat.historyFrom = chat.historyFrom.filter((h) => str(h.user) !== userId);
  await chat.save();
  await groups.detachMember(chat._id, userId);

  const updated = await groups.ensureAdmin(chat._id);
  if (updated) {
    await groups.postSystemMessage(
      updated,
      me,
      leaving
        ? `${req.user.username} left the group`
        : `${req.user.username} removed ${removed?.username || 'someone'}`
    );
    groups.emitGroupUpdated(updated);
  }

  res.status(200).json({
    success: true,
    data: leaving || !updated ? { left: leaving, chatId: str(chat._id) } : await groups.groupForViewer(chat._id, req.user),
  });
});

/* ======================================================
   MAKE / REMOVE ADMIN
====================================================== */
exports.setAdmin = catchAsync(async (req, res) => {
  const me = req.user.id;
  const { userId } = req.params;
  const chat = await loadGroup(req.params.chatId, me);
  if (!chat) return notFound(res);
  if (!isAdmin(chat, me)) {
    return res.status(403).json({ success: false, message: 'Only admins can change admins' });
  }
  if (typeof req.body?.admin !== 'boolean') return bad(res, 'admin must be true or false');
  if (!chat.participants.some((p) => str(p) === userId)) {
    return res.status(404).json({ success: false, message: 'Not in this group' });
  }

  const target = await User.findById(userId).select('username').lean();
  const already = isAdmin(chat, userId);
  if (req.body.admin === already) {
    return res.status(200).json({ success: true, data: await groups.groupForViewer(chat._id, req.user) });
  }
  if (!req.body.admin && chat.admins.length === 1) {
    return bad(res, 'A group needs at least one admin');
  }

  chat.admins = req.body.admin
    ? [...chat.admins, userId]
    : chat.admins.filter((a) => str(a) !== userId);
  await chat.save();

  const who = userId === me ? 'themselves' : target?.username || 'someone';
  await groups.postSystemMessage(
    chat,
    me,
    req.body.admin
      ? `${req.user.username} made ${who} an admin`
      : `${req.user.username} removed ${who} as admin`
  );
  groups.emitGroupUpdated(chat);
  res.status(200).json({ success: true, data: await groups.groupForViewer(chat._id, req.user) });
});
