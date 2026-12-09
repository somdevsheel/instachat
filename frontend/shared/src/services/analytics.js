/**
 * Product analytics from the apps: track('screen_view', { screen })
 * queues an event; batches go to POST /analytics/events every 15s, at
 * 20 events, or on flush(). Only signed-in users are tracked, and the
 * server keeps only names it knows (backend services/analytics.service.js
 * CLIENT_EVENTS). Failures are dropped silently: analytics must never
 * get in the way of the app.
 */
import api from './api';
import Storage from '../utils/storage';
import { ANALYTICS_PLATFORM } from '../platform';

const FLUSH_MS = 15000;
const MAX_QUEUE = 20;
const MAX_PENDING = 200;

let queue = [];
let timer = null;
let enabled = true;

const schedule = () => {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, FLUSH_MS);
};

/** Sends everything queued. Resolves to the number of events sent. */
export const flush = async () => {
  if (!queue.length) return 0;
  const batch = queue.slice(0, 50);
  queue = queue.slice(batch.length);
  try {
    if (!(await Storage.getToken())) return 0;
    await api.post('/analytics/events', { platform: ANALYTICS_PLATFORM, events: batch });
    return batch.length;
  } catch {
    return 0;
  } finally {
    if (queue.length) schedule();
  }
};

/** Queues one event. props: flat strings/numbers/booleans. */
export const track = (name, props) => {
  if (!enabled || typeof name !== 'string') return;
  queue.push({ name, props, at: new Date().toISOString() });
  if (queue.length > MAX_PENDING) queue = queue.slice(-MAX_PENDING);
  if (queue.length >= MAX_QUEUE) flush();
  else schedule();
};

/** Turns tracking off/on (e.g. a user preference). Off also clears the queue. */
export const setAnalyticsEnabled = (value) => {
  enabled = Boolean(value);
  if (!enabled) queue = [];
};

// Test helper.
export const _queued = () => queue.slice();

export default { track, flush, setAnalyticsEnabled };
