/**
 * A community group: about, join/leave, the group's posts (members post),
 * members (admins can remove), edit/delete for admins/creator.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, Image, FlatList, Alert, TouchableOpacity, TextInput, ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import * as groupApi from '@instachat/shared/src/api/Group.api';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';
import { Header, Button, PhotoPicker, uploadPhotos, Empty, formatDate, s } from './common';
import usePullToRefresh from '../../hooks/usePullToRefresh';

export default function GroupDetailScreen({ navigation, route }) {
  const { groupId } = route.params;
  const myId = useSelector((st) => st.auth.user?._id);
  const [group, setGroup] = useState(null);
  const [missing, setMissing] = useState(false);
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState([]);
  const [posting, setPosting] = useState(false);
  const [showMembers, setShowMembers] = useState(false);

  const load = useCallback(async () => {
    try {
      const [g, p] = await Promise.all([groupApi.getGroupById(groupId), groupApi.getGroupPosts(groupId)]);
      setGroup(g.data);
      setPosts(p.data || []);
      setCursor(p.hasMore ? p.nextCursor : null);
    } catch {
      setMissing(true);
    }
  }, [groupId]);
  const { refreshing, onRefresh } = usePullToRefresh(load);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const more = async () => {
    if (!cursor) return;
    const p = await groupApi.getGroupPosts(groupId, { before: cursor });
    setPosts((prev) => [...prev, ...(p.data || [])]);
    setCursor(p.hasMore ? p.nextCursor : null);
  };

  const fail = (err, fallback) => Alert.alert('Something went wrong', err?.response?.data?.message || fallback);

  const toggle = async () => {
    try {
      await groupApi.toggleGroupMembership(groupId);
      load();
    } catch (err) {
      fail(err, "Couldn't update your membership");
    }
  };

  const post = async () => {
    if (!text.trim() && !photo.length) return;
    setPosting(true);
    try {
      const [imageKey] = await uploadPhotos(photo);
      const res = await groupApi.createGroupPost(groupId, { text: text.trim(), imageKey });
      setPosts((prev) => [res.data, ...prev]);
      setText('');
      setPhoto([]);
    } catch (err) {
      fail(err, "Couldn't post");
    } finally {
      setPosting(false);
    }
  };

  const confirm = (title, message, action) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: title, style: 'destructive', onPress: action },
    ]);

  const deletePost = (p) =>
    confirm('Delete', 'Delete this post?', async () => {
      try {
        await groupApi.deleteGroupPost(groupId, p._id);
        setPosts((prev) => prev.filter((x) => x._id !== p._id));
      } catch (err) {
        fail(err, "Couldn't delete the post");
      }
    });

  const removeMember = (m) =>
    confirm('Remove', `Remove ${m.username} from the group?`, async () => {
      try {
        await groupApi.removeGroupMember(groupId, m._id);
        load();
      } catch (err) {
        fail(err, "Couldn't remove them");
      }
    });

  const deleteGroup = () =>
    confirm('Delete', `Delete "${group.name}" and all its posts?`, async () => {
      try {
        await groupApi.deleteGroup(groupId);
        navigation.goBack();
      } catch (err) {
        fail(err, "Couldn't delete the group");
      }
    });

  if (missing) {
    return (
      <SafeAreaView style={s.container}>
        <Header title="Group" onBack={() => navigation.goBack()} />
        <Empty icon="people-outline" text="This group isn't available." />
      </SafeAreaView>
    );
  }
  if (!group) {
    return (
      <SafeAreaView style={s.container}>
        <Header title="Group" onBack={() => navigation.goBack()} />
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />
      </SafeAreaView>
    );
  }

  const creatorId = String(group.creator?._id || group.creator);
  const header = (
    <View>
      {!!group.coverImage && <Image source={{ uri: group.coverImage }} style={s.cover} />}
      <Text style={[s.cardTitle, { fontSize: 22 }]}>{group.name}</Text>
      <Text style={s.muted}>
        {group.membersCount} member{group.membersCount === 1 ? '' : 's'} · created by {group.creator?.username}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, marginVertical: 12, flexWrap: 'wrap' }}>
        {group.isCreator ? (
          <Button label="Delete group" danger onPress={deleteGroup} />
        ) : (
          <Button label={group.isMember ? 'Leave' : 'Join'} secondary={group.isMember} onPress={toggle} />
        )}
        {group.isAdmin && (
          <Button label="Edit" secondary onPress={() => navigation.navigate(ROUTES.COMMUNITY_FORM, { kind: 'groups', item: group })} />
        )}
        <Button label={showMembers ? 'Hide members' : 'Members'} secondary onPress={() => setShowMembers((v) => !v)} />
      </View>
      {!!group.description && (
        <View style={s.section}>
          <Text style={s.body}>{group.description}</Text>
        </View>
      )}
      {showMembers && (
        <View style={s.section}>
          <Text style={s.sectionTitle}>Members</Text>
          {group.members.map((m) => (
            <View key={m._id} style={s.row}>
              <Image source={avatarSource(m.profilePicture)} style={s.avatar} />
              <Text
                style={[s.body, { flex: 1 }]}
                onPress={() => navigation.navigate(ROUTES.USER_PROFILE, { username: m.username })}
              >
                {m.username}
                {String(m._id) === creatorId ? '  · creator' : ''}
              </Text>
              {group.isAdmin && String(m._id) !== creatorId && String(m._id) !== myId && (
                <TouchableOpacity onPress={() => removeMember(m)} accessibilityRole="button">
                  <Text style={{ color: colors.danger }}>Remove</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </View>
      )}
      {group.isMember && (
        <View style={s.section}>
          <TextInput
            style={[s.input, { minHeight: 60, textAlignVertical: 'top' }]}
            placeholder="Write something to the group…"
            placeholderTextColor={colors.textFaint}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2000}
            accessibilityLabel="Write something to the group"
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 8 }}>
            <PhotoPicker items={photo} onChange={setPhoto} label="Photo" />
            <Button label={posting ? 'Posting…' : 'Post'} onPress={post} disabled={posting || (!text.trim() && !photo.length)} />
          </View>
        </View>
      )}
      <Text style={[s.sectionTitle, { marginTop: 4 }]}>Posts</Text>
    </View>
  );

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <Header title={group.name} onBack={() => navigation.goBack()} />
      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
        data={posts}
        keyExtractor={(p) => p._id}
        ListHeaderComponent={header}
        contentContainerStyle={{ padding: 16 }}
        onEndReached={more}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          <Text style={s.muted}>{group.isMember ? 'No posts yet. Say hello!' : 'No posts yet. Join to post.'}</Text>
        }
        renderItem={({ item: p }) => (
          <View style={s.card}>
            <View style={s.row}>
              <Image source={avatarSource(p.author?.profilePicture)} style={s.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>{p.author?.username}</Text>
                <Text style={s.muted}>{formatDate(p.createdAt)}</Text>
              </View>
              {p.canDelete && (
                <TouchableOpacity onPress={() => deletePost(p)} accessibilityLabel="Delete post">
                  <Text style={{ color: colors.danger }}>Delete</Text>
                </TouchableOpacity>
              )}
            </View>
            {!!p.text && <Text style={[s.body, { marginTop: 6 }]}>{p.text}</Text>}
            {!!p.image?.url && (
              <Image source={{ uri: p.image.url }} style={[s.cover, { marginTop: 8, aspectRatio: 4 / 3 }]} />
            )}
          </View>
        )}
      />
    </SafeAreaView>
  );
}
