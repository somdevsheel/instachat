/**
 * Notification settings: for each kind (likes, comments, follows,
 * mentions, reposts, messages), show it in the app and/or push it.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Switch, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  getNotificationSettings,
  updateNotificationSettings,
} from '@instachat/shared/src/api/Notification.api';
import { NOTIFICATION_KINDS } from '@instachat/shared/src/utils/notificationDisplay';
import colors from '../../theme/colors';

const Toggle = ({ label, value, onToggle, disabled }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Switch
      value={value}
      onValueChange={onToggle}
      disabled={disabled}
      accessibilityLabel={label}
      trackColor={{ false: colors.border, true: colors.accent }}
      thumbColor="#fff"
    />
  </View>
);

export default function NotificationSettingsScreen({ navigation }) {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getNotificationSettings()
      .then((res) => setPrefs(res?.data || null))
      .catch(() => setError('Could not load your notification settings.'));
  }, []);

  const toggle = async (kind, channel) => {
    const before = prefs;
    const value = !prefs[kind][channel];
    setPrefs({ ...prefs, [kind]: { ...prefs[kind], [channel]: value } });
    setSaving(true);
    setError('');
    try {
      const res = await updateNotificationSettings({ [kind]: { [channel]: value } });
      if (res?.data) setPrefs(res.data);
    } catch (err) {
      setPrefs(before);
      setError(err?.response?.data?.message || 'Could not save that change.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Notifications</Text>
        <View style={{ width: 24 }} />
      </View>

      {!prefs ? (
        <View style={styles.center}>
          {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={colors.accent} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {NOTIFICATION_KINDS.map(({ key, label, inAppNote }) => (
            <View key={key} style={styles.section}>
              <Text style={styles.sectionTitle}>{label}</Text>
              {inAppNote ? (
                <Text style={styles.note}>{inAppNote}</Text>
              ) : (
                <Toggle
                  label="In the app"
                  value={prefs[key].inApp}
                  onToggle={() => toggle(key, 'inApp')}
                  disabled={saving}
                />
              )}
              <Toggle
                label="Push notifications"
                value={prefs[key].push}
                onToggle={() => toggle(key, 'push')}
                disabled={saving}
              />
            </View>
          ))}
          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { paddingBottom: 32 },
  section: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sectionTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 4 },
  note: { color: colors.textSecondary, fontSize: 13, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  rowLabel: { color: colors.textSecondary, fontSize: 14 },
  error: { color: colors.danger, textAlign: 'center', margin: 16 },
});
