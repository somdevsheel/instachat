/**
 * storage.native.js: mobile build (Metro picks this over storage.js).
 *
 * The auth token lives in the OS keychain/keystore (expo-secure-store),
 * not AsyncStorage, which is plain, unencrypted app storage. The cached
 * user profile is not secret and stays in AsyncStorage.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import logger from './logger';

const KEYS = {
  TOKEN: 'userToken',
  REFRESH_TOKEN: 'refreshToken',
  USER: 'userData',
};

// The API client reads the token on every request; keep it in memory so
// that isn't a keychain round-trip each time. undefined = not loaded yet.
let cachedToken;

const Storage = {
  /* =========================
     AUTH STORAGE
  ========================= */

  setToken: async (token) => {
    if (!token) return;
    cachedToken = token;
    try {
      await SecureStore.setItemAsync(KEYS.TOKEN, token);
      // Drop any plaintext copy left by older app versions.
      await AsyncStorage.removeItem(KEYS.TOKEN);
    } catch (e) {
      logger.error('Failed to save token:', e);
    }
  },

  getToken: async () => {
    if (cachedToken !== undefined) return cachedToken;
    try {
      let token = await SecureStore.getItemAsync(KEYS.TOKEN);

      // One-time migration: app versions before secure storage kept the
      // token in AsyncStorage. Move it so those users stay logged in.
      if (!token) {
        const legacy = await AsyncStorage.getItem(KEYS.TOKEN);
        if (legacy) {
          await SecureStore.setItemAsync(KEYS.TOKEN, legacy);
          await AsyncStorage.removeItem(KEYS.TOKEN);
          token = legacy;
        }
      }

      cachedToken = token || null;
      return cachedToken;
    } catch {
      return null;
    }
  },

  // Long-lived, single-use refresh token (see services/api.js). Read
  // only when the access token expires, so no in-memory copy.
  setRefreshToken: async (refreshToken) => {
    if (!refreshToken) return;
    try {
      await SecureStore.setItemAsync(KEYS.REFRESH_TOKEN, refreshToken);
    } catch (e) {
      logger.error('Failed to save refresh token:', e);
    }
  },

  getRefreshToken: async () => {
    try {
      return await SecureStore.getItemAsync(KEYS.REFRESH_TOKEN);
    } catch {
      return null;
    }
  },

  setUser: async (user) => {
    if (!user) return;
    try {
      await AsyncStorage.setItem(KEYS.USER, JSON.stringify(user));
    } catch (e) {
      logger.error('Failed to save user:', e);
    }
  },

  getUser: async () => {
    try {
      const val = await AsyncStorage.getItem(KEYS.USER);
      return val ? JSON.parse(val) : null;
    } catch {
      return null;
    }
  },

  clearSession: async () => {
    cachedToken = null;
    try {
      await SecureStore.deleteItemAsync(KEYS.TOKEN);
      await SecureStore.deleteItemAsync(KEYS.REFRESH_TOKEN);
    } catch (e) {
      logger.error('Failed to clear secure token:', e);
    }
    try {
      await AsyncStorage.multiRemove([
        KEYS.TOKEN,
        KEYS.USER,
      ]);
    } catch (e) {
      logger.error('Failed to clear session:', e);
    }
  },
};

export default Storage;
