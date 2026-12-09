/**
 * Bottom-sheet modal for the reel options "View insights" (my reel) and
 * "About this account" (someone else's).
 *   mode: 'insights' | 'about'
 */
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Image } from 'react-native';
import { getReelInsights } from '@instachat/shared/src/api/reels.api';
import { getAccountAbout } from '@instachat/shared/src/api/User.api';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';

const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';

const Stat = ({ label, value }) => (
  <View style={styles.stat}>
    <Text style={styles.statValue}>{value}</Text>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

export default function ReelInfoModal({ visible, mode, reelId, username, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    setData(null);
    setError('');
    const load = mode === 'insights' ? getReelInsights(reelId) : getAccountAbout(username);
    load
      .then((res) => alive && setData(res.data))
      .catch(() => alive && setError(mode === 'insights' ? 'Could not load insights.' : 'Could not load this account.'));
    return () => {
      alive = false;
    };
  }, [visible, mode, reelId, username]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <Text style={styles.title}>{mode === 'insights' ? 'Reel insights' : 'About this account'}</Text>

        {!data ? (
          <View style={styles.center}>
            {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={colors.accent} />}
          </View>
        ) : mode === 'insights' ? (
          <>
            <View style={styles.grid}>
              <Stat label="Plays" value={data.views} />
              <Stat label="Likes" value={data.likes} />
              <Stat label="Comments" value={data.comments} />
              <Stat label="Saves" value={data.saves} />
              <Stat label="Reposts" value={data.reposts} />
              <Stat label="Sent" value={data.shares} />
            </View>
            <Text style={styles.line}>
              Engagement rate:{' '}
              {data.engagementRate == null ? '—' : `${(data.engagementRate * 100).toFixed(1)}%`}
            </Text>
            <Text style={styles.muted}>Posted {formatDate(data.postedAt)}</Text>
          </>
        ) : (
          <View style={styles.about}>
            <Image source={avatarSource(data.profilePicture)} style={styles.avatar} />
            <Text style={styles.username}>@{data.username}</Text>
            {!!data.name && <Text style={styles.muted}>{data.name}</Text>}
            <Text style={styles.line}>Joined {formatDate(data.joinedAt)}</Text>
            <Text style={styles.muted}>{data.isPrivate ? 'Private account' : 'Public account'}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button">
          <Text style={styles.closeText}>Close</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    paddingBottom: 32,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 12,
  },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '700', textAlign: 'center', marginBottom: 16 },
  center: { minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.danger },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  stat: { width: '33.33%', alignItems: 'center', paddingVertical: 10 },
  statValue: { color: colors.textPrimary, fontSize: 20, fontWeight: '700' },
  statLabel: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  line: { color: colors.textPrimary, fontSize: 14, textAlign: 'center', marginTop: 8 },
  muted: { color: colors.textSecondary, fontSize: 13, textAlign: 'center', marginTop: 4 },
  about: { alignItems: 'center' },
  avatar: { width: 72, height: 72, borderRadius: 36, marginBottom: 8 },
  username: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  close: { marginTop: 20, alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 24 },
  closeText: { color: colors.accentLight, fontSize: 15, fontWeight: '600' },
});
