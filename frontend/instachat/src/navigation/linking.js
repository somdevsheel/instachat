/**
 * Deep links: instachat://p/<id> and https://<web>/p/<id> open the same
 * screens as the web routes (/p/:postId, /reel/:reelId, /profile/:username).
 * Links only resolve once signed in; before that they open the app.
 */
import { ROUTES } from './routes.constants';
import { WEB_URL } from '../constants/legal';
import { APP_SCHEME } from '../utils/shareLinks';

export const linking = {
  prefixes: [APP_SCHEME, WEB_URL],
  config: {
    screens: {
      [ROUTES.POST_DETAIL]: 'p/:postId',
      [ROUTES.REEL_DETAIL]: 'reel/:reelId',
      [ROUTES.USER_PROFILE]: 'profile/:username',
      [ROUTES.GROUP_DETAIL]: 'groups/:groupId',
      [ROUTES.EVENT_DETAIL]: 'events/:eventId',
      [ROUTES.LISTING_DETAIL]: 'marketplace/:listingId',
    },
  },
};
