/**
 * Profiles (and /auth/me) carry the first page of posts plus
 * postsNextCursor. This loads the rest as the profile scrolls:
 *   const more = useMorePosts(profile);
 *   <ScrollView onScroll={more.onScroll} scrollEventThrottle={200}>
 *   <FlatList data={more.posts} …/> {more.footer}
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, TouchableOpacity, Text, View } from 'react-native';
import { getUserPostsPage } from '@instachat/shared/src/api/Posts.api';
import colors from '../theme/colors';

export default function useMorePosts(profile) {
  const [extra, setExtra] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    setExtra([]);
    setError(false);
    setCursor(profile?.postsNextCursor || null);
  }, [profile?._id, profile?.postsNextCursor]);

  const loadMore = useCallback(async () => {
    if (!cursor || busy.current || !profile?._id) return;
    busy.current = true;
    setLoading(true);
    setError(false);
    try {
      const res = await getUserPostsPage(profile._id, { before: cursor });
      setExtra((prev) => {
        const seen = new Set([...(profile.posts || []), ...prev].map((p) => p._id));
        return [...prev, ...(res?.data || []).filter((p) => !seen.has(p._id))];
      });
      setCursor(res?.nextCursor || null);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [cursor, profile]);

  // Near the bottom of the surrounding ScrollView: fetch the next page.
  const onScroll = useCallback(
    ({ nativeEvent }) => {
      const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
      if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 600 && !error) loadMore();
    },
    [loadMore, error]
  );

  const footer = loading ? (
    <View style={{ padding: 16 }}>
      <ActivityIndicator color={colors.accent} />
    </View>
  ) : error ? (
    <TouchableOpacity onPress={loadMore} style={{ padding: 16, alignItems: 'center' }} accessibilityRole="button">
      <Text style={{ color: colors.accentLight }}>Couldn&apos;t load more posts. Tap to retry.</Text>
    </TouchableOpacity>
  ) : null;

  return {
    posts: [...(profile?.posts || []), ...extra],
    hasMore: Boolean(cursor),
    loading,
    error,
    loadMore,
    onScroll,
    footer,
  };
}
