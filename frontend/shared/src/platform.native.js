/**
 * Per-platform settings for the shared code: this is the mobile build
 * (see platform.js for web).
 */
import { Platform } from 'react-native';
import Toast from 'react-native-toast-message';

// No cookies: login returns a refresh token, kept in SecureStore.
export const AUTH_MODE = 'refresh';

// React Native's flag: true in development builds, false in release.
export const IS_DEV = typeof __DEV__ !== 'undefined' && __DEV__;

// Set EXPO_PUBLIC_API_URL / EXPO_PUBLIC_SOCKET_URL in
// frontend/instachat/.env for local dev (e.g. http://<your-LAN-IP>:5000).
// Builds default to production.
export const DEFAULT_API_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://api.grownoww.com/api/v1';
export const DEFAULT_SOCKET_URL =
  process.env.EXPO_PUBLIC_SOCKET_URL || 'https://api.grownoww.com';

export const showNotificationToast = (notification) => {
  Toast.show({
    type: 'info',
    text1: notification.sender?.username || 'New Notification',
    text2: notification.message,
    position: 'top',
    visibilityTime: 3000,
    topOffset: 50,
    onPress: () => Toast.hide(),
  });
};

// Analytics platform tag (services/analytics.js).
export const ANALYTICS_PLATFORM = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'mobile';
