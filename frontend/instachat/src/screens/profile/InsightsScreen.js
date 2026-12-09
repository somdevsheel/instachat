/**
 * Creator insights for your own account: reach and engagement over the
 * last 7, 30 or 90 days (GET /users/me/insights).
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Image, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { getMyInsights } from '@instachat/shared/src/api/User.api';
import {
  INSIGHT_PERIODS,
  INSIGHT_METRICS,
  changeLabel,
  formatCount,
} from '@instachat/shared/src/utils/insightsDisplay';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';

const Stat = ({ value, label }) => (
  <View style={styles.stat}>
    <Text style={styles.statValue}>{value}</Text>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

const Bars = ({ values, days, label }) => {
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${total} over ${days.length} days, most on one day ${Math.max(0, ...values)}`}
    >
      <View style={styles.bars}>
        {values.map((v, i) => (
          <View key={days[i]} style={[styles.bar, { height: `${Math.max(2, (v / max) * 100)}%` }]} />
        ))}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{days[0]}</Text>
        <Text style={styles.axisText}>{days[days.length - 1]}</Text>
      </View>
    </View>
  );
};

export default function InsightsScreen({ navigation }) {
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState('profileViews');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  // Pull-to-refresh re-runs the load effect.
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  };

  useEffect(() => {
    let alive = true;
    setError('');
    getMyInsights(days)
      .then((res) => alive && setData(res?.data || null))
      .catch(() => alive && setError("Couldn't load your insights. Pull down to try again."))
      .finally(() => alive && setRefreshing(false));
    return () => {
      alive = false;
    };
  }, [days, reloadKey]);

  const current = INSIGHT_METRICS.find((m) => m.key === metric);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Insights</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.periods} accessibilityRole="tablist">
        {INSIGHT_PERIODS.map((p) => (
          <TouchableOpacity
            key={p.value}
            style={[styles.period, days === p.value && styles.periodActive]}
            onPress={() => setDays(p.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: days === p.value }}
          >
            <Text style={[styles.periodText, days === p.value && styles.periodTextActive]}>{p.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {!data ? (
        <View style={styles.center}>
          {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={colors.accent} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
          <View style={styles.grid}>
            <Stat value={formatCount(data.followersCount)} label="Followers" />
            <Stat value={`${data.engagementRate}%`} label="Engagement rate" />
            <Stat value={formatCount(data.contentInPeriod)} label="Posts & reels shared" />
            <Stat value={formatCount(data.totals.unfollows)} label="Unfollows" />
          </View>

          <View style={styles.grid}>
            {INSIGHT_METRICS.map((m) => (
              <TouchableOpacity
                key={m.key}
                style={[styles.stat, metric === m.key && styles.statActive]}
                onPress={() => setMetric(m.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: metric === m.key }}
              >
                <Text style={styles.statValue}>{formatCount(data.totals[m.key])}</Text>
                <Text style={styles.statLabel}>{m.label}</Text>
                <Text style={styles.change}>{changeLabel(data.totals[m.key], data.previous[m.key])}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Bars values={data.series[metric]} days={data.series.days} label={current.label} />

          <Text style={styles.sectionTitle}>Top content this period</Text>
          {data.topContent.length === 0 ? (
            <Text style={styles.note}>No likes on your posts or reels in this period yet.</Text>
          ) : (
            data.topContent.map((c) => (
              <TouchableOpacity
                key={c._id}
                style={styles.topRow}
                onPress={() =>
                  c.kind === 'reel'
                    ? navigation.navigate(ROUTES.REEL_DETAIL, { reelId: c._id })
                    : navigation.navigate(ROUTES.POST_DETAIL, { postId: c._id })
                }
              >
                {c.thumbnail && c.mediaType === 'image' ? (
                  <Image source={{ uri: c.thumbnail }} style={styles.thumb} />
                ) : (
                  <View style={[styles.thumb, styles.thumbPlaceholder]}>
                    <Ionicons name={c.kind === 'reel' ? 'film-outline' : 'document-text-outline'} size={20} color={colors.textSecondary} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.caption} numberOfLines={1}>{c.caption || 'Untitled'}</Text>
                  <Text style={styles.note}>
                    +{formatCount(c.likesInPeriod)} likes · {formatCount(c.commentsCount)} comments
                    {c.viewsCount !== undefined ? ` · ${formatCount(c.viewsCount)} views` : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            ))
          )}
          <Text style={[styles.note, { marginTop: 16 }]}>
            Days are in UTC. Views count each viewer once per reel and don&apos;t include your own.
          </Text>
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
  periods: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 8 },
  period: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface },
  periodActive: { backgroundColor: colors.accent },
  periodText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  periodTextActive: { color: colors.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statActive: { borderColor: colors.accent },
  statValue: { color: colors.textPrimary, fontSize: 20, fontWeight: '700' },
  statLabel: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  change: { color: colors.accentLight, fontSize: 12, fontWeight: '600', marginTop: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 140, borderBottomWidth: 1, borderBottomColor: colors.border },
  bar: { flex: 1, backgroundColor: colors.accent, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  axisText: { color: colors.textFaint, fontSize: 11 },
  sectionTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginTop: 8 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  thumb: { width: 52, height: 52, borderRadius: 8 },
  thumbPlaceholder: { backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  caption: { color: colors.textPrimary, fontSize: 14 },
  note: { color: colors.textSecondary, fontSize: 13 },
  error: { color: colors.danger, textAlign: 'center', margin: 16 },
});
