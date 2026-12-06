/**
 * Image source for a user's avatar: the first non-empty URI given, or
 * the bundled default (works offline, no third-party placeholder host).
 *
 *   <Image source={avatarSource(user?.profilePicture)} />
 *   <Image source={avatarSource(localPreview, user?.profilePicture)} />
 */
export const DEFAULT_AVATAR = require('../../assets/default-avatar.png');

export const avatarSource = (...uris) => {
  const uri = uris.find(u => typeof u === 'string' && u.trim() !== '');
  return uri ? { uri } : DEFAULT_AVATAR;
};
