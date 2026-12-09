/**
 * "Delivered" receipts: a message is delivered to a recipient once one of
 * their devices is connected. Messages sent while someone is online are
 * delivered at once (sendMessage); the rest are marked when they next
 * connect (socket.service), and the senders get `messages_delivered`.
 */
const Message = require('../models/message.model');
const redis = require('../config/redis');
const logger = require('../utils/logger');

const BATCH = 500;

/** Which of `userIds` have a connected device right now. */
const onlineIds = async (userIds) => {
  const ids = userIds.map(String);
  if (!ids.length) return new Set();
  try {
    const flags = await Promise.all(ids.map((id) => redis.exists(`user:${id}:online`)));
    return new Set(ids.filter((_, i) => flags[i] === 1));
  } catch {
    return new Set();
  }
};

/**
 * Marks everything waiting for `userId` as delivered and tells each
 * sender, per chat: { chatId, userId, at }.
 */
const deliverPending = async (io, userId) => {
  const uid = String(userId);
  try {
    const pending = await Message.find({
      $or: [{ receiver: uid }, { recipients: uid }],
      'deliveredTo.user': { $ne: uid },
      deletedForEveryone: { $ne: true },
    })
      .sort({ createdAt: -1 })
      .limit(BATCH)
      .select('_id chat sender')
      .lean();
    if (!pending.length) return 0;

    const at = new Date();
    await Message.updateMany(
      { _id: { $in: pending.map((m) => m._id) }, 'deliveredTo.user': { $ne: uid } },
      { $push: { deliveredTo: { user: uid, at } } }
    );

    const notify = new Map(); // `${sender}:${chat}`
    for (const m of pending) {
      notify.set(`${m.sender}:${m.chat}`, { sender: String(m.sender), chatId: String(m.chat) });
    }
    for (const { sender, chatId } of notify.values()) {
      io.to(sender).emit('messages_delivered', { chatId, userId: uid, at });
    }
    return pending.length;
  } catch (err) {
    logger.warn(`deliverPending failed for ${uid}: ${err.message}`);
    return 0;
  }
};

module.exports = { onlineIds, deliverPending };
