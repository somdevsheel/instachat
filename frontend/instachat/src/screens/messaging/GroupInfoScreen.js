/**
 * Group details: members, rename / add / remove / admin changes for
 * admins, and leaving for everyone. Route params: { chatId }.
 */
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  renameGroup,
  removeGroupMember,
  setGroupAdmin,
} from '@instachat/shared/src/api/Chat.api';
import {
  refreshChat,
  chatUpserted,
  chatRemoved,
} from '@instachat/shared/src/redux/slices/chatSlice';
import { isGroupAdmin } from '@instachat/shared/src/utils/chatDisplay';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';

const GroupInfoScreen = () => {
  const navigation = useNavigation();
  const dispatch = useDispatch();
  const { chatId } = useRoute().params || {};
  const chat = useSelector(state => state.chat.chats.find(c => c._id === chatId));
  const myId = useSelector(state => state.auth.user?._id);

  const [name, setName] = useState(chat?.groupName || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dispatch(refreshChat(chatId));
  }, [dispatch, chatId]);

  useEffect(() => {
    setName(chat?.groupName || '');
  }, [chat?.groupName]);

  if (!chat) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />
      </SafeAreaView>
    );
  }

  const amAdmin = isGroupAdmin(chat, myId);

  const run = async fn => {
    setBusy(true);
    try {
      const res = await fn();
      if (res?.data?._id) dispatch(chatUpserted(res.data));
      return true;
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || 'Something went wrong');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const memberOptions = member => {
    if (!amAdmin || member._id === myId) return;
    const memberIsAdmin = isGroupAdmin(chat, member._id);
    Alert.alert(member.username, '', [
      {
        text: memberIsAdmin ? 'Remove as admin' : 'Make admin',
        onPress: () => run(() => setGroupAdmin(chat._id, member._id, !memberIsAdmin)),
      },
      {
        text: 'Remove from group',
        style: 'destructive',
        onPress: () => run(() => removeGroupMember(chat._id, member._id)),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const leave = () => {
    Alert.alert('Leave group?', "You'll stop getting its messages.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          if (await run(() => removeGroupMember(chat._id, myId))) {
            dispatch(chatRemoved(chat._id));
            navigation.navigate(ROUTES.CHAT_LIST);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Group details</Text>
        <View style={{ width: 24 }} />
      </View>

      {amAdmin ? (
        <View style={styles.renameRow}>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Group name"
            placeholderTextColor={colors.textFaint}
            maxLength={60}
          />
          <TouchableOpacity
            onPress={() => run(() => renameGroup(chat._id, name.trim()))}
            disabled={busy || name.trim() === (chat.groupName || '')}
          >
            <Text
              style={[styles.action, (busy || name.trim() === (chat.groupName || '')) && styles.disabled]}
            >
              Save
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        !!chat.groupName && <Text style={styles.groupName}>{chat.groupName}</Text>
      )}

      <Text style={styles.section}>{chat.participants.length} MEMBERS</Text>
      <FlatList
        data={chat.participants}
        keyExtractor={item => item._id}
        ListHeaderComponent={
          amAdmin ? (
            <TouchableOpacity
              style={styles.row}
              onPress={() =>
                navigation.navigate(ROUTES.NEW_CHAT, {
                  addToChatId: chat._id,
                  exclude: chat.participants.map(p => p._id),
                })
              }
            >
              <View style={[styles.avatar, styles.addIcon]}>
                <Ionicons name="person-add-outline" size={18} color={colors.accentLight} />
              </View>
              <Text style={styles.action}>Add people</Text>
            </TouchableOpacity>
          ) : null
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.row}
            onPress={() => memberOptions(item)}
            disabled={!amAdmin || item._id === myId || busy}
          >
            <Image source={avatarSource(item.profilePicture)} style={styles.avatar} />
            <Text style={styles.username}>
              {item.username}
              {item._id === myId ? ' (you)' : ''}
            </Text>
            {isGroupAdmin(chat, item._id) && <Text style={styles.badge}>Admin</Text>}
          </TouchableOpacity>
        )}
        ListFooterComponent={
          <TouchableOpacity style={styles.leave} onPress={leave} disabled={busy}>
            <Text style={styles.leaveText}>Leave group</Text>
          </TouchableOpacity>
        }
      />
    </SafeAreaView>
  );
};

export default GroupInfoScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  renameRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginRight: 12,
    fontSize: 15,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceRaised,
  },
  groupName: { color: colors.textPrimary, fontSize: 18, fontWeight: '600', marginBottom: 8 },
  action: { color: colors.accentLight, fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  section: { color: colors.textFaint, fontSize: 12, fontWeight: '600', marginVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 12, backgroundColor: colors.surfaceRaised },
  addIcon: { alignItems: 'center', justifyContent: 'center' },
  username: { flex: 1, fontSize: 15, color: colors.textPrimary },
  badge: {
    fontSize: 11,
    color: colors.textSecondary,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  leave: { paddingVertical: 20 },
  leaveText: { color: colors.danger, fontSize: 15, fontWeight: '600' },
});
