/**
 * storage.js: web build (mobile uses storage.native.js, which keeps
 * tokens in SecureStore).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import logger from './logger';

const KEYS = {
  TOKEN: 'userToken',
  USER: 'userData',
};

const Storage = {
  /* =========================
     AUTH STORAGE
  ========================= */

  setToken: async (token) => {
    if (!token) return;
    try {
      await AsyncStorage.setItem(KEYS.TOKEN, token);
    } catch (e) {
      logger.error('Failed to save token:', e);
    }
  },

  getToken: async () => {
    try {
      return await AsyncStorage.getItem(KEYS.TOKEN);
    } catch {
      return null;
    }
  },

  // On web the refresh token is an httpOnly cookie that scripts never
  // see; these exist so shared callers needn't check the platform.
  setRefreshToken: async () => {},
  getRefreshToken: async () => null,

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
