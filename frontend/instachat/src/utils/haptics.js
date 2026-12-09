// Haptic feedback that never throws (no-ops on web and on devices
// without a haptic engine).
import * as Haptics from 'expo-haptics';

const safe = (fn) => () => {
  try {
    fn()?.catch?.(() => {});
  } catch {
    // unsupported platform
  }
};

/** A like, a follow: a light tap. */
export const tapLight = safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
/** Switching a tab or option. */
export const tapSelection = safe(() => Haptics.selectionAsync());
/** Something finished (post shared, upload done). */
export const tapSuccess = safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
