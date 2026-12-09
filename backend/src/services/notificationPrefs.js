/**
 * Notification preferences: for each kind, whether it shows in the app
 * and whether it sends a push. Stored on User.notificationPrefs; anything
 * missing counts as on.
 */
const User = require('../models/user.model');

const KINDS = ['likes', 'comments', 'follows', 'mentions', 'reposts', 'messages', 'community'];

const KIND_BY_TYPE = {
  like: 'likes',
  comment: 'comments',
  follow: 'follows',
  follow_request: 'follows',
  mention: 'mentions',
  story_mention: 'mentions',
  repost: 'reposts',
  message: 'messages',
  event_invite: 'community',
  event_reminder: 'community',
  group_post: 'community',
};

/** Full prefs object with defaults filled in. */
const normalize = (stored) =>
  Object.fromEntries(
    KINDS.map((k) => [
      k,
      {
        inApp: stored?.[k]?.inApp !== false,
        push: stored?.[k]?.push !== false,
      },
    ])
  );

const getPrefs = async (userId) => {
  const user = await User.findById(userId).select('notificationPrefs').lean();
  return normalize(user?.notificationPrefs);
};

/** { inApp, push } for one notification type sent to `userId`. */
const channelsFor = async (userId, type) => {
  const kind = KIND_BY_TYPE[type];
  if (!kind) return { inApp: true, push: true };
  return (await getPrefs(userId))[kind];
};

/** Which of `userIds` want push for chat messages. */
const wantsMessagePush = async (userIds) => {
  if (!userIds.length) return [];
  const off = await User.find({ _id: { $in: userIds }, 'notificationPrefs.messages.push': false })
    .select('_id')
    .lean();
  const offIds = new Set(off.map((u) => String(u._id)));
  return userIds.map(String).filter((id) => !offIds.has(id));
};

/**
 * Applies a partial update like { likes: { push: false } }. Returns the
 * new prefs, or { error }.
 */
const updatePrefs = async (userId, body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid settings' };
  const $set = {};
  for (const [kind, value] of Object.entries(body)) {
    if (!KINDS.includes(kind)) return { error: `Unknown notification kind: ${kind}` };
    if (!value || typeof value !== 'object') return { error: `Invalid value for ${kind}` };
    for (const channel of ['inApp', 'push']) {
      if (value[channel] === undefined) continue;
      if (typeof value[channel] !== 'boolean') return { error: `${kind}.${channel} must be true or false` };
      $set[`notificationPrefs.${kind}.${channel}`] = value[channel];
    }
  }
  if (Object.keys($set).length) await User.updateOne({ _id: userId }, { $set });
  return { prefs: await getPrefs(userId) };
};

module.exports = { KINDS, KIND_BY_TYPE, normalize, getPrefs, channelsFor, wantsMessagePush, updatePrefs };
