import React, { useEffect, useRef } from 'react';
import { StatusBar, AppState } from 'react-native';
import { Provider, useSelector } from 'react-redux';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import * as Notifications from 'expo-notifications';
import store from '@instachat/shared/src/redux/store';
import { onSessionInvalid } from '@instachat/shared/src/services/api';
import { logout } from '@instachat/shared/src/redux/slices/authSlice';
import AppNavigator from './src/navigation/AppNavigator';
import OfflineBanner from './src/components/OfflineBanner';
import { initBackgroundUpload } from './src/services/backgroundUpload';
import { initSocket, disconnectSocket } from '@instachat/shared/src/services/socket';
import {
  registerForPushNotifications,
  unregisterPushNotifications,
} from './src/services/pushNotifications';
import { navigate } from './src/navigation/navigationRef';
import { ROUTES } from './src/navigation/routes.constants';
import logger from '@instachat/shared/src/utils/logger';
import { flush as flushAnalytics } from '@instachat/shared/src/services/analytics';

// Send queued analytics when the app goes to the background.
AppState.addEventListener('change', (state) => {
  if (state === 'background') flushAnalytics();
});

// Session revoked elsewhere (logout everywhere, password change, ban):
// return to the login screen instead of failing every request.
onSessionInvalid((message) => {
  if (!store.getState().auth.isAuthenticated) return;
  store.dispatch(logout());
  Toast.show({
    type: 'info',
    text1: 'Signed out',
    text2: message || 'Please log in again.',
  });
});

// Socket initialization component
const SocketInitializer = () => {
  const { isAuthenticated, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (isAuthenticated && user?._id) {
      logger.debug('🔌 Initializing socket for user:', user._id);
      initSocket();
    } else {
      logger.debug('🔌 Disconnecting socket - user not authenticated');
      disconnectSocket();
    }

    // Cleanup on unmount
    return () => {
      disconnectSocket();
    };
  }, [isAuthenticated, user?._id]);

  return null;
};

// Registers the device for push notifications once logged in, and routes
// the user to the right screen when they tap a notification.
const PushNotificationInitializer = () => {
  const { isAuthenticated, user } = useSelector((state) => state.auth);
  const tokenRef = useRef(null);

  useEffect(() => {
    if (isAuthenticated && user?._id) {
      registerForPushNotifications().then((token) => {
        tokenRef.current = token;
      });
    } else if (tokenRef.current) {
      unregisterPushNotifications(tokenRef.current);
      tokenRef.current = null;
    }
  }, [isAuthenticated, user?._id]);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;

        if (data?.type === 'chat' && data.chatId) {
          navigate(ROUTES.CHAT_DETAIL, {
            chatId: data.chatId,
            receiverId: data.senderId,
            username: data.senderUsername,
          });
        } else if (data?.type === 'notification') {
          navigate(ROUTES.NOTIFICATIONS);
        }
      }
    );

    return () => subscription.remove();
  }, []);

  return null;
};

export default function App() {
  useEffect(() => {
    // Background uploads only (no auth, no crypto)
    initBackgroundUpload();
  }, []);

  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <SocketInitializer />
        <PushNotificationInitializer />
        <AppNavigator />
        <OfflineBanner />
        <Toast />
      </SafeAreaProvider>
    </Provider>
  );
}