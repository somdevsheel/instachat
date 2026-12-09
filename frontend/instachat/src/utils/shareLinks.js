/**
 * Public links to content. They open the web app, or this app when it
 * is installed and app links / universal links are set up for WEB_URL
 * (DEPLOYMENT.md §4.13). instachat:// links always open the app.
 */
import { Share } from 'react-native';
import { WEB_URL } from '../constants/legal';

export const APP_SCHEME = 'instachat://';

export const postLink = (postId) => `${WEB_URL}/p/${postId}`;
export const reelLink = (reelId) => `${WEB_URL}/reel/${reelId}`;
export const profileLink = (username) => `${WEB_URL}/profile/${encodeURIComponent(username)}`;

/** Opens the system share sheet with `url` (copy, messages, other apps…). */
export const shareLink = (url, message) =>
  Share.share(message ? { message: `${message}\n${url}`, url } : { message: url, url });
