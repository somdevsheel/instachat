import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';
import { setOnline } from '@instachat/shared/src/services/connectivity';
import colors from '../theme/colors';

// isInternetReachable is null while unknown: treat that as online.
const reachable = (s) => s.isConnected !== false && s.isInternetReachable !== false;

/**
 * Feeds NetInfo into the shared connectivity state and shows a strip at the
 * top: "No connection" while offline (likes and follows wait and go out
 * later), then "Back online" for a moment.
 */
export default function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState('online'); // online | offline | back
  const anim = useRef(new Animated.Value(0)).current;
  const hideTimer = useRef(null);

  useEffect(() => {
    let wasOnline = true;
    const unsubscribe = NetInfo.addEventListener((s) => {
      const isUp = reachable(s);
      setOnline(isUp);
      if (isUp === wasOnline) return;
      wasOnline = isUp;
      clearTimeout(hideTimer.current);
      if (!isUp) {
        setState('offline');
      } else {
        setState('back');
        hideTimer.current = setTimeout(() => setState('online'), 2000);
      }
    });
    return () => {
      unsubscribe();
      clearTimeout(hideTimer.current);
    };
  }, []);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: state === 'online' ? 0 : 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [state, anim]);

  if (state === 'online') return null;
  const offline = state === 'offline';

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[
        styles.bar,
        { paddingTop: insets.top + 6, backgroundColor: offline ? colors.surfaceRaised : colors.success },
        { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) }] },
      ]}
    >
      <Ionicons name={offline ? 'cloud-offline-outline' : 'cloud-done-outline'} size={16} color={colors.textPrimary} />
      <Text style={styles.text}>
        {offline ? 'No connection. Likes and follows will be sent when you’re back online.' : 'Back online'}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    elevation: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  text: { flex: 1, color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
});
