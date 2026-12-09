/**
 * A random per-install id, sent as X-Device-Id on every API request.
 * The server uses it to keep devices of banned accounts from signing in
 * again (backend services/moderation.service.js). It is not tied to the
 * hardware and survives logout; reinstalling the app or clearing site
 * data makes a new one.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'instachat.deviceId';

export const newDeviceId = () => {
  const bytes = new Uint8Array(16);
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

let cached = null;
let loading = null;

/** Resolves to this install's id, creating and storing it the first time. */
export const getDeviceId = () => {
  if (cached) return Promise.resolve(cached);
  if (!loading) {
    loading = (async () => {
      let id = null;
      try {
        id = await AsyncStorage.getItem(KEY);
      } catch {
        id = null;
      }
      if (!id || !/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
        id = newDeviceId();
        try {
          await AsyncStorage.setItem(KEY, id);
        } catch {
          // Storage unavailable: the id lasts for this session only.
        }
      }
      cached = id;
      return id;
    })().finally(() => {
      loading = null;
    });
  }
  return loading;
};
