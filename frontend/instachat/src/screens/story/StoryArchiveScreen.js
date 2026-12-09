/**
 * Your story archive (only you see it). Tap a story to watch it.
 * With route params { pick: true } or { highlight }, it's the highlight
 * editor: select stories, give a title, save.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  Image,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useSelector } from 'react-redux';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  getArchive,
  createHighlight,
  updateHighlight,
} from '@instachat/shared/src/api/Story.api';
import colors from '../../theme/colors';
import usePullToRefresh from '../../hooks/usePullToRefresh';

const TILE = (Dimensions.get('window').width - 4 * 3) / 3;

const StoryArchiveScreen = () => {
  const navigation = useNavigation();
  const { pick = false, highlight = null } = useRoute().params || {};
  const editing = pick || !!highlight;
  const user = useSelector(state => state.auth.user);

  const [stories, setStories] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState(highlight?.title || '');
  const [picked, setPicked] = useState(() => new Set((highlight?.stories || []).map(s => s._id)));
  const [saving, setSaving] = useState(false);

  const load = useCallback(async before => {
    setLoading(true);
    try {
      const res = await getArchive({ before, limit: 30 });
      setStories(prev => (before ? [...prev, ...res.data] : res.data));
      setCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } catch {
      Alert.alert('Error', 'Could not load your archive');
    } finally {
      setLoading(false);
    }
  }, []);
  const reloadArchive = useCallback(() => load(), [load]);
  const { refreshing, onRefresh } = usePullToRefresh(reloadArchive);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = id =>
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onTile = (item, index) => {
    if (editing) {
      toggle(item._id);
      return;
    }
    navigation.navigate('STORY_VIEWER', {
      stories: stories.map(s => ({ ...s, user })),
      initialIndex: index,
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      if (highlight) {
        const before = new Set(highlight.stories.map(s => s._id));
        await updateHighlight(highlight._id, {
          title: title.trim(),
          addStoryIds: [...picked].filter(id => !before.has(id)),
          removeStoryIds: [...before].filter(id => !picked.has(id)),
        });
      } else {
        await createHighlight({ title: title.trim(), storyIds: [...picked] });
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not save the highlight');
      setSaving(false);
    }
  };

  const canSave = !!title.trim() && (highlight || picked.size > 0) && !saving;

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {highlight ? 'Edit highlight' : pick ? 'New highlight' : 'Story archive'}
        </Text>
        {editing ? (
          <TouchableOpacity onPress={save} disabled={!canSave}>
            {saving ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <Text style={[styles.save, !canSave && styles.disabled]}>Save</Text>
            )}
          </TouchableOpacity>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      {editing && (
        <TextInput
          style={styles.input}
          placeholder="Highlight title"
          placeholderTextColor={colors.textFaint}
          value={title}
          onChangeText={setTitle}
          maxLength={30}
        />
      )}
      {!editing && <Text style={styles.note}>Only you can see your archive.</Text>}

      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
        data={stories}
        keyExtractor={item => item._id}
        numColumns={3}
        columnWrapperStyle={{ gap: 4 }}
        contentContainerStyle={{ gap: 4, paddingBottom: 24 }}
        onEndReached={() => hasMore && !loading && load(cursor)}
        onEndReachedThreshold={0.5}
        renderItem={({ item, index }) => (
          <TouchableOpacity style={styles.tile} onPress={() => onTile(item, index)}>
            {item.media?.type === 'image' ? (
              <Image source={{ uri: item.media.url }} style={styles.tileImg} />
            ) : (
              <View style={[styles.tileImg, styles.videoTile]}>
                <Ionicons name="play" size={24} color="#fff" />
              </View>
            )}
            <Text style={styles.date}>
              {new Date(item.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            </Text>
            {editing && (
              <Ionicons
                name={picked.has(item._id) ? 'checkmark-circle' : 'ellipse-outline'}
                size={22}
                color={picked.has(item._id) ? colors.accent : '#fff'}
                style={styles.check}
              />
            )}
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />
          ) : (
            <Text style={styles.empty}>Stories you share are kept here after they disappear.</Text>
          )
        }
        ListFooterComponent={loading && stories.length ? <ActivityIndicator color={colors.accent} /> : null}
      />
    </SafeAreaView>
  );
};

export default StoryArchiveScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  save: { color: colors.accentLight, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  input: {
    marginHorizontal: 16,
    marginBottom: 10,
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceRaised,
  },
  note: { color: colors.textSecondary, fontSize: 13, paddingHorizontal: 16, marginBottom: 8 },
  tile: { width: TILE, height: TILE * 1.6, backgroundColor: colors.surfaceRaised },
  tileImg: { width: '100%', height: '100%' },
  videoTile: { alignItems: 'center', justifyContent: 'center' },
  date: {
    position: 'absolute',
    top: 6,
    left: 6,
    color: '#fff',
    fontSize: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: 'hidden',
  },
  check: { position: 'absolute', top: 6, right: 6 },
  empty: { color: colors.textSecondary, textAlign: 'center', marginTop: 40, paddingHorizontal: 24 },
});
