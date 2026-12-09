/**
 * How a chat is shown in inboxes and headers, for 1-to-1 and group
 * chats alike.
 */
const idOf = (v) => String(v?._id || v || '');

/** The other person in a 1-to-1 chat (null for groups). */
export const otherParticipant = (chat, myId) =>
  chat?.isGroup ? null : (chat?.participants || []).find((p) => idOf(p) !== String(myId)) || null;

/** Group name, or the members' names ("ann, bob and 2 others"). */
export const chatTitle = (chat, myId) => {
  if (!chat) return '';
  if (!chat.isGroup) return otherParticipant(chat, myId)?.username || 'Chat';
  if (chat.groupName) return chat.groupName;
  const others = (chat.participants || [])
    .filter((p) => idOf(p) !== String(myId))
    .map((p) => p.username)
    .filter(Boolean);
  if (!others.length) return 'Group';
  if (others.length <= 3) return others.join(', ');
  return `${others.slice(0, 2).join(', ')} and ${others.length - 2} others`;
};

export const isGroupAdmin = (chat, userId) =>
  !!chat?.isGroup && (chat.admins || []).some((a) => idOf(a) === String(userId));

/** Inbox preview line; group messages are prefixed with the sender. */
export const lastMessagePreview = (chat, myId) => {
  const m = chat?.lastMessage;
  if (!m) return '';
  let body;
  if (m.deletedForEveryone) body = 'Message deleted';
  else if (m.type === 'system') return m.text || '';
  else if (m.text) body = m.text;
  else if (m.type === 'image') body = 'Sent a photo';
  else if (m.type === 'video') body = 'Sent a video';
  else if (m.type === 'shared_post') body = 'Shared a post';
  else if (m.type === 'shared_reel') body = 'Shared a reel';
  else body = 'Message';
  if (!chat.isGroup) return body;
  const sender = idOf(m.sender) === String(myId) ? 'You' : m.sender?.username;
  return sender ? `${sender}: ${body}` : body;
};

/**
 * Where my message has got to: 'seen' (read by someone else), 'delivered'
 * (reached a device) or 'sent'. `count` is how many people, for groups.
 */
export const messageStatus = (message, myId) => {
  const others = (list) =>
    new Set((list || []).map((r) => idOf(r.user)).filter((id) => id && id !== String(myId)));
  const read = others(message?.readBy);
  if (read.size) return { status: 'seen', count: read.size };
  const delivered = others(message?.deliveredTo);
  if (delivered.size) return { status: 'delivered', count: delivered.size };
  return { status: 'sent', count: 0 };
};

export const messageStatusLabel = ({ status, count }, isGroup) => {
  if (status === 'seen') return isGroup ? `Seen by ${count}` : 'Seen';
  if (status === 'delivered') return 'Delivered';
  return 'Sent';
};

/** "Active now" / "Active 5 minutes ago" / '' (hidden or unknown). */
export const presenceLabel = (user) => {
  if (!user) return '';
  if (user.online) return 'Active now';
  return user.lastSeen ? `Active ${user.lastSeen}` : '';
};
