import React, { useCallback, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useDispatch, useSelector } from 'react-redux';
import { setUnreadCount } from '@instachat/shared/src/redux/slices/notificationSlice';
import { getUnreadCount } from '@instachat/shared/src/api/Notification.api';
import logger from '@instachat/shared/src/utils/logger';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';

const POLL_MS = 60000; // the socket pushes new ones; this only corrects drift

/**
 * Header bell with the unread-notification badge. The count comes from the
 * store (the socket bumps it live); it is re-read from the API whenever the
 * screen gains focus, the app returns to the foreground, and once a minute.
 */
const NotificationBell = ({ style, color = '#fff', size = 22 }) => {
  const navigation = useNavigation();
  const dispatch = useDispatch();
  const unread = useSelector((s) => s.notifications.unreadCount);

  const refresh = useCallback(async () => {
    try {
      const res = await getUnreadCount();
      dispatch(setUnreadCount(res?.data?.count ?? 0));
    } catch (err) {
      logger.warn('Unread count failed', err?.message);
    }
  }, [dispatch]);

  useFocusEffect(
    useCallback(() => {
      refresh();
      const timer = setInterval(refresh, POLL_MS);
      return () => clearInterval(timer);
    }, [refresh])
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <TouchableOpacity
      style={[styles.wrap, style]}
      onPress={() => navigation.navigate(ROUTES.NOTIFICATIONS)}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
    >
      <Ionicons name={unread > 0 ? 'heart' : 'heart-outline'} size={size} color={color} />
      {unread > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

export default NotificationBell;

const styles = StyleSheet.create({
  wrap: { position: 'relative', justifyContent: 'center', alignItems: 'center' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: colors.accentPink,
    borderRadius: 10,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: 'bold' },
});
