/**
 * Group chat helpers shared by chat.controller.js and
 * groupChat.controller.js (and account deletion).
 */
const mongoose = require('mongoose');
const Chat = require('../models/chat.model');
const Message = require('../models/message.model');
const { getIO } = require('./socket.service');
const { getUserStatus } = require('../utils/userStatus.util');
const { collectMediaKeys, deleteS3Keys } = require('../utils/s3Media');

const MAX_GROUP_MEMBERS = 32; // including the creator

const str = (v) => String(v?._id || v);

/**
 * Unread messages for a user across all chats: 1-to-1 messages
 * addressed to them, and group messages they were a recipient of.
 */
const countUnread = (userId) =>
  Message.countDocuments({
    $or: [{ receiver: userId }, { recipients: userId }],
    'readBy.user': { $ne: userId },
  });

/** Pushes a fresh unread count to each user (socket only). */
const emitUnreadCounts = async (userIds) => {
  const io = getIO();
  await Promise.all(
    userIds.map(async (id) => {
      io.to(str(id)).emit('unread_count_updated', { count: await countUnread(id) });
    })
  );
};

/** When `userId` may start reading a chat (null = all of it). */
const historyStart = (chat, userId) => {
  if (!chat?.isGroup) return null;
  const entry = (chat.historyFrom || []).find((h) => str(h.user) === str(userId));
  return entry ? entry.at : null;
};

/** A group as clients get it: members populated, with online status. */
const groupForViewer = async (chatId, viewer) => {
  const chat = await Chat.findById(chatId)
    .populate('participants', 'username profilePicture lastSeen activityStatusVisible')
    .select('-historyFrom')
    .lean();
  if (!chat) return null;
  chat.participants = await Promise.all(
    chat.participants.map(async (u) => ({ ...u, ...(await getUserStatus(u, viewer)) }))
  );
  return chat;
};

/**
 * Records a group event ("X added Y") as a system message from `actorId`,
 * makes it the chat's last message and delivers it to the other members.
 */
const postSystemMessage = async (chat, actorId, text) => {
  const recipients = chat.participants.map(str).filter((id) => id !== str(actorId));
  let message = await Message.create({
    chat: chat._id,
    sender: actorId,
    receiver: null,
    recipients,
    text,
    type: 'system',
    readBy: [{ user: actorId }],
  });
  await Chat.updateOne({ _id: chat._id }, { $set: { lastMessage: message._id } });
  message = await message.populate({ path: 'sender', select: 'username profilePicture' });

  const io = getIO();
  const payload = { ...message.toObject(), chat: str(chat._id), reactions: [] };
  recipients.forEach((id) => io.to(id).emit('message_received', payload));
  await emitUnreadCounts(recipients);
  return message;
};

/**
 * Tells every current member the group changed (name, members, admins)
 * so inboxes and open chats refresh.
 */
const emitGroupUpdated = (chat) => {
  const io = getIO();
  chat.participants.map(str).forEach((id) =>
    io.to(id).emit('group_updated', { chatId: str(chat._id) })
  );
};

/** Someone is no longer in the group: close their room and tell them. */
const detachMember = async (chatId, userId) => {
  const io = getIO();
  io.in(str(userId)).socketsLeave(str(chatId));
  io.to(str(userId)).emit('removed_from_group', { chatId: str(chatId) });
  // Messages they never read there shouldn't count as unread any more.
  await Message.updateMany(
    { chat: chatId, recipients: userId, 'readBy.user': { $ne: userId } },
    { $push: { readBy: { user: userId } } }
  );
  await emitUnreadCounts([userId]);
};

/**
 * A group with members but no admins (the last one left or deleted their
 * account) makes its longest-standing remaining member an admin.
 * Returns the updated chat.
 */
const ensureAdmin = async (chatId) => {
  const chat = await Chat.findById(chatId);
  if (!chat || !chat.isGroup) return chat;
  if (!chat.participants.length) {
    // Nobody left: remove the group, its messages and their files.
    const withFiles = await Message.find({ chat: chat._id, 'attachment.originalKey': { $exists: true } })
      .select('attachment')
      .lean();
    await deleteS3Keys(withFiles.flatMap((m) => collectMediaKeys(m.attachment)));
    await Message.deleteMany({ chat: chat._id });
    await Chat.deleteOne({ _id: chat._id });
    return null;
  }
  if (!chat.admins.length) {
    chat.admins = [chat.participants[0]];
    await chat.save();
  }
  return chat;
};

module.exports = {
  MAX_GROUP_MEMBERS,
  countUnread,
  emitUnreadCounts,
  historyStart,
  groupForViewer,
  postSystemMessage,
  emitGroupUpdated,
  detachMember,
  ensureAdmin,
  isObjectId: (v) => mongoose.isValidObjectId(v),
};
