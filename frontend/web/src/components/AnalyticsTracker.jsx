import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { track, flushAnalytics } from '@instachat/shared';

// Route -> screen name without ids or usernames (/p/abc -> "post").
const SCREEN_BY_SEGMENT = {
  '': 'home',
  p: 'post',
  reel: 'reel',
  tags: 'tag',
  messages: 'messages',
  profile: 'profile',
};

export const screenOf = (pathname) => {
  const [first = '', second] = pathname.replace(/^\/+/, '').split('/');
  if (first === 'profile') return second ? 'profile_other' : 'profile_own';
  if (first === 'messages' && second) return 'chat';
  const base = SCREEN_BY_SEGMENT[first] || first;
  const detail = second && ['groups', 'events', 'marketplace'].includes(first) ? '_detail' : '';
  return `${base}${detail}`.slice(0, 40) || 'home';
};

/** Product analytics: app opens and screen views (shared services/analytics.js). */
export default function AnalyticsTracker() {
  const location = useLocation();
  const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);

  useEffect(() => {
    if (isAuthenticated) track('app_open');
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) track('screen_view', { screen: screenOf(location.pathname) });
  }, [location.pathname, isAuthenticated]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushAnalytics();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  return null;
}
