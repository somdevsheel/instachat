import React, { useEffect, useState } from 'react';
import { setOnline } from '@instachat/shared';

/**
 * Feeds the browser's online/offline events into the shared connectivity
 * state and shows a strip while offline (likes, saves and follows wait and
 * are sent on reconnect), then "Back online" for a moment.
 */
export default function OfflineBanner() {
  const [state, setState] = useState(() => (navigator.onLine === false ? 'offline' : 'online'));

  useEffect(() => {
    setOnline(navigator.onLine !== false);
    let timer;
    const up = () => {
      setOnline(true);
      setState('back');
      clearTimeout(timer);
      timer = setTimeout(() => setState('online'), 2000);
    };
    const down = () => {
      setOnline(false);
      clearTimeout(timer);
      setState('offline');
    };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      clearTimeout(timer);
    };
  }, []);

  if (state === 'online') return null;
  return (
    <div className={`offline-banner ${state === 'back' ? 'offline-banner-back' : ''}`} role="status" aria-live="polite">
      {state === 'offline'
        ? "You're offline. Likes, saves and follows will be sent when you reconnect."
        : 'Back online'}
    </div>
  );
}
