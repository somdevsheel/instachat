/**
 * Online/offline state shared by web and mobile. The platform feeds it
 * (web: window online/offline events; mobile: NetInfo) and the API client
 * and the "No connection" banners read it.
 */
let online = true;
const listeners = new Set();

export const isOnline = () => online;

export const setOnline = (value) => {
  const next = value !== false;
  if (next === online) return;
  online = next;
  listeners.forEach((fn) => {
    try {
      fn(online);
    } catch {
      // a broken listener must not stop the others
    }
  });
};

/** Calls fn(isOnline) on every change; returns an unsubscribe function. */
export const onConnectivityChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export class OfflineError extends Error {
  constructor(message = "You're offline") {
    super(message);
    this.code = 'OFFLINE';
  }
}

/**
 * Resolves when the device is back online, or rejects with OfflineError
 * after timeoutMs.
 */
export const whenOnline = (timeoutMs = 10 * 60 * 1000) =>
  online
    ? Promise.resolve()
    : new Promise((resolve, reject) => {
        const stop = onConnectivityChange((isUp) => {
          if (!isUp) return;
          clearTimeout(timer);
          stop();
          resolve();
        });
        const timer = setTimeout(() => {
          stop();
          reject(new OfflineError('Still offline; the action was not sent'));
        }, timeoutMs);
      });
