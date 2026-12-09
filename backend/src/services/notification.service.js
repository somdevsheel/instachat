const Notification = require('../models/notification.model');
const User = require('../models/user.model');
const { getIO, getSocketIdByUserId } = require('./socket.service');
const pushService = require('./push.service');
const graph = require('./graph.service');
const logger = require('../utils/logger');
const prefs = require('./notificationPrefs');

const PUSH_BODY_BY_TYPE = {
  like: 'liked your post',
  comment: 'commented on your post',
  follow: 'started following you',
  follow_request: 'requested to follow you',
  message: 'sent you a message',
  mention: 'mentioned you',
  repost: 'reposted your content',
  story_mention: 'mentioned you in their story',
  event_invite: 'invited you to an event',
  event_reminder: 'Your event starts soon',
  group_post: 'posted in your group',
};

/**
 * Create and emit notification
 */
exports.createNotification = async (data) => {
  const { recipient, sender, type, post, story, event, group, message } = data;

  // Don't notify yourself
  if (recipient.toString() === sender.toString()) {
    return null;
  }

  // No notifications between users where either has blocked the other
  // (e.g. @mentions on a third party's post).
  if (await graph.isBlockedEitherWay(recipient.toString(), sender.toString())) {
    return null;
  }

  // The recipient's settings for this kind of notification.
  const channels = await prefs.channelsFor(recipient, type);
  if (!channels.inApp && !channels.push) return null;
  if (!channels.inApp) {
    // Push only: nothing to keep in the list.
    const who = await User.findById(sender).select('username').lean();
    pushService
      .sendPushToUsers(recipient, {
        title: who?.username || 'InstaChat',
        body: message || PUSH_BODY_BY_TYPE[type] || 'sent you a notification',
        data: { type: 'notification', notificationType: type },
      })
      .catch((err) => logger.error('Push notification error:', err.message));
    return null;
  }

  // Create notification
  const notification = await Notification.create({
    recipient,
    sender,
    type,
    post,
    story,
    event,
    group,
    message,
  });

  // Populate sender details
  await notification.populate('sender', 'username profilePicture');
  if (notification.post) {
    await notification.populate('post', 'media');
  }

  // Emit real-time notification via Socket.IO
  const io = getIO();
  const recipientSocketId = await getSocketIdByUserId(recipient);

  if (recipientSocketId) {
    io.to(recipientSocketId).emit('notification:new', {
      ...notification.toObject(),
      _id: notification._id.toString(),
    });
  }

  if (!channels.push) return notification;

  pushService
    .sendPushToUsers(recipient, {
      title: notification.sender.username,
      body: message || PUSH_BODY_BY_TYPE[type] || 'sent you a notification',
      data: {
        type: 'notification',
        notificationId: notification._id.toString(),
        notificationType: type,
      },
    })
    .catch((err) => logger.error('Push notification error:', err.message));

  return notification;
};

/**
 * Folds likes, comments, reposts and follows of the same kind, on the same
 * post, on the same day into one item ("ann and 12 others liked your
 * post"). Input newest-first; every item gets:
 *   ids         the notifications it stands for (mark these read)
 *   actors      up to 3 of the people, newest first
 *   actorCount  how many different people
 */
const GROUPABLE = new Set(['like', 'comment', 'repost', 'follow']);
const MAX_ACTORS = 3;

const groupNotifications = (rows) => {
  const out = [];
  const byKey = new Map();
  for (const n of rows) {
    const senderId = String(n.sender?._id || n.sender);
    const key = GROUPABLE.has(n.type)
      ? [
          n.type,
          n.message,
          String(n.post?._id || n.post || ''),
          new Date(n.createdAt).toISOString().slice(0, 10),
        ].join('|')
      : null;
    const group = key && byKey.get(key);
    if (!group) {
      const item = {
        ...n,
        ids: [String(n._id)],
        actors: n.sender ? [n.sender] : [],
        actorCount: 1,
        senders: new Set([senderId]),
      };
      if (key) byKey.set(key, item);
      out.push(item);
      continue;
    }
    group.ids.push(String(n._id));
    if (!n.read) group.read = false;
    if (!group.senders.has(senderId)) {
      group.senders.add(senderId);
      group.actorCount += 1;
      if (group.actors.length < MAX_ACTORS && n.sender) group.actors.push(n.sender);
    }
  }
  return out.map(({ senders, ...item }) => item);
};
exports.groupNotifications = groupNotifications;

/**
 * Get user notifications with pagination (grouped within the page; pass
 * ?grouped=false for one row per notification).
 */
exports.getUserNotifications = async (userId, page = 1, limit = 20, { grouped = true } = {}) => {
  const skip = (page - 1) * limit;

  const notifications = await Notification.find({ recipient: userId })
    .populate('sender', 'username profilePicture')
    .populate('post', 'media')
    .populate('event', 'name date')
    .populate('group', 'name')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  return grouped ? groupNotifications(notifications) : notifications;
};

/** Marks several of the user's notifications read (a grouped item). */
exports.markManyAsRead = async (ids, userId) => {
  const result = await Notification.updateMany(
    { _id: { $in: ids }, recipient: userId, read: false },
    { read: true }
  );
  return result.modifiedCount || 0;
};

/**
 * Get unread count
 */
exports.getUnreadCount = async (userId) => {
  const count = await Notification.countDocuments({
    recipient: userId,
    read: false,
  });

  return count;
};

/**
 * Mark notification as read
 */
exports.markAsRead = async (notificationId, userId) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: notificationId, recipient: userId },
    { read: true },
    { new: true }
  ).populate('sender', 'username profilePicture');

  return notification;
};

/**
 * Mark all as read
 */
exports.markAllAsRead = async (userId) => {
  await Notification.updateMany(
    { recipient: userId, read: false },
    { read: true }
  );

  return true;
};

/**
 * Delete notification
 */
exports.deleteNotification = async (notificationId, userId) => {
  const notification = await Notification.findOneAndDelete({
    _id: notificationId,
    recipient: userId,
  });

  return notification;
};