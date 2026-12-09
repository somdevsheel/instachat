/**
 * Story highlights on a profile. Tapping one plays it; the owner can
 * add one ("New"), and long-press to edit or delete.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, Image, ScrollView, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  getUserHighlights,
  getHighlight,
  deleteHighlight,
} from '@instachat/shared/src/api/Story.api';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';

const HighlightsRow = ({ userId, isOwn }) => {
  const navigation = useNavigation();
  const [highlights, setHighlights] = useState([]);

  // Reload when coming back (e.g. after creating one).
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      getUserHighlights(userId)
        .then(res => setHighlights(res?.data || []))
        .catch(() => setHighlights([]));
    }, [userId])
  );

  const open = async h => {
    try {
      const res = await getHighlight(h._id);
      if (res?.data?.stories?.length) {
        navigation.navigate('STORY_VIEWER', { stories: res.data.stories, initialIndex: 0 });
      }
    } catch {
      Alert.alert('Unavailable', 'This highlight is no longer available.');
    }
  };

  const manage = h => {
    if (!isOwn) return;
    Alert.alert(h.title, '', [
      {
        text: 'Edit',
        onPress: async () => {
          try {
            const res = await getHighlight(h._id);
            navigation.navigate(ROUTES.STORY_ARCHIVE, { highlight: res.data });
          } catch {
            // gone
          }
        },
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteHighlight(h._id).catch(() => {});
          setHighlights(prev => prev.filter(x => x._id !== h._id));
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  if (!isOwn && highlights.length === 0) return null;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {isOwn && (
        <TouchableOpacity
          style={styles.item}
          onPress={() => navigation.navigate(ROUTES.STORY_ARCHIVE, { pick: true })}
          accessibilityLabel="New highlight"
        >
          <View style={[styles.cover, styles.newCover]}>
            <Ionicons name="add" size={28} color={colors.textPrimary} />
          </View>
          <Text style={styles.title}>New</Text>
        </TouchableOpacity>
      )}
      {highlights.map(h => (
        <TouchableOpacity
          key={h._id}
          style={styles.item}
          onPress={() => open(h)}
          onLongPress={() => manage(h)}
          accessibilityLabel={`Highlight ${h.title}`}
        >
          <View style={styles.cover}>
            {h.cover?.media?.type === 'image' ? (
              <Image source={{ uri: h.cover.media.url }} style={styles.coverImg} />
            ) : (
              <Ionicons name="play" size={22} color={colors.textSecondary} />
            )}
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {h.title}
          </Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
};

export default HighlightsRow;

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, paddingVertical: 10, gap: 14 },
  item: { alignItems: 'center', width: 68 },
  cover: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 2,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  newCover: { borderStyle: 'dashed' },
  coverImg: { width: '100%', height: '100%' },
  title: { color: colors.textPrimary, fontSize: 12, marginTop: 4, maxWidth: 68 },
});
