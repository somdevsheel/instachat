/**
 * How a notification (possibly a grouped one: actors + actorCount, see
 * backend notification.service) reads in the list.
 */
const DEFAULT_TEXT = {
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

/** The people, newest first, falling back to `sender` for old payloads. */
export const notificationActors = (n) =>
  (n?.actors?.length ? n.actors : n?.sender ? [n.sender] : []).filter(Boolean);

/** { who: 'ann and 12 others', what: 'liked your post' } */
export const notificationText = (n) => {
  const actors = notificationActors(n);
  const count = Math.max(n?.actorCount || 1, actors.length);
  const first = actors[0]?.username || 'Someone';
  let who = first;
  if (count === 2 && actors[1]) who = `${first} and ${actors[1].username}`;
  else if (count > 1) who = `${first} and ${count - 1} ${count - 1 === 1 ? 'other' : 'others'}`;
  return { who, what: n?.message || DEFAULT_TEXT[n?.type] || 'sent you a notification' };
};

/** Every notification id an item stands for. */
export const notificationIds = (n) => (n?.ids?.length ? n.ids : n?._id ? [n._id] : []);

/** Settings screen rows, in order. */
export const NOTIFICATION_KINDS = [
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments and replies' },
  { key: 'follows', label: 'New followers and requests' },
  { key: 'mentions', label: 'Mentions (posts, comments and stories)' },
  { key: 'reposts', label: 'Reposts' },
  { key: 'messages', label: 'Messages', inAppNote: 'Messages always show in your inbox' },
  { key: 'community', label: 'Groups and events (invites, reminders, group posts)' },
];
