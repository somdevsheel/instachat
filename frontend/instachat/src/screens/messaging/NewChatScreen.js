/**
 * New message: pick one person to open a 1-to-1 chat, or switch to
 * "New group" to pick several and create a group chat. Also used to add
 * people to an existing group (route params: { addToChatId, exclude }).
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useDispatch } from 'react-redux';
import { useNavigation, useRoute } from '@react-navigation/native';
import { getMutualFollowers, searchUsers } from '@instachat/shared/src/api/User.api';
import { addGroupMembers } from '@instachat/shared/src/api/Chat.api';
import {
  createGroup,
  getOrCreateChat,
  chatUpserted,
} from '@instachat/shared/src/redux/slices/chatSlice';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';

const NewChatScreen = () => {
  const navigation = useNavigation();
  const dispatch = useDispatch();
  const { addToChatId, exclude = [] } = useRoute().params || {};
  const addMode = !!addToChatId;

  const [groupMode, setGroupMode] = useState(addMode);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState([]);
  const [groupName, setGroupName] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getMutualFollowers()
      .then(res => setSuggestions(res?.data || []))
      .catch(() => setSuggestions([]))
      .finally(() => setLoading(false));
  }, []);

  // Search everyone once something is typed (debounced).
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return undefined;
    }
    const timer = setTimeout(() => {
      searchUsers(encodeURIComponent(q))
        .then(res => setResults(res?.data || []))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const hidden = useMemo(() => new Set(exclude.map(String)), [exclude]);
  const list = (query.trim() ? results : suggestions).filter(u => !hidden.has(String(u._id)));
  const isSelected = u => selected.some(s => s._id === u._id);

  const openDirect = async user => {
    const result = await dispatch(getOrCreateChat(user._id));
    if (getOrCreateChat.fulfilled.match(result)) {
      navigation.replace(ROUTES.CHAT_DETAIL, {
        chatId: result.payload._id,
        username: user.username,
        receiverId: user._id,
        profilePicture: user.profilePicture,
      });
    } else {
      Alert.alert('Error', result.payload || 'Could not open the chat');
    }
  };

  const handlePress = user => {
    if (!groupMode) {
      openDirect(user);
      return;
    }
    setSelected(prev => (isSelected(user) ? prev.filter(s => s._id !== user._id) : [...prev, user]));
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      if (addMode) {
        const res = await addGroupMembers(addToChatId, selected.map(u => u._id));
        dispatch(chatUpserted(res.data));
        navigation.goBack();
        return;
      }
      const result = await dispatch(
        createGroup({ name: groupName.trim(), userIds: selected.map(u => u._id) })
      );
      if (createGroup.fulfilled.match(result)) {
        navigation.replace(ROUTES.CHAT_DETAIL, { chatId: result.payload._id, isGroup: true });
      } else {
        Alert.alert('Error', result.payload || 'Could not create the group');
      }
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not add them');
    } finally {
      setSubmitting(false);
    }
  };

  const minPeople = addMode ? 1 : 2;
  const canSubmit = groupMode && selected.length >= minPeople && !submitting;
  const title = addMode ? 'Add people' : groupMode ? 'New group' : 'New message';

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>{title}</Text>
        {groupMode ? (
          <TouchableOpacity onPress={handleSubmit} disabled={!canSubmit}>
            {submitting ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <Text style={[styles.action, !canSubmit && styles.actionDisabled]}>
                {addMode ? 'Add' : 'Create'}
              </Text>
            )}
          </TouchableOpacity>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      {!addMode && (
        <TouchableOpacity
          style={styles.modeRow}
          onPress={() => {
            setGroupMode(v => !v);
            setSelected([]);
          }}
        >
          <Ionicons
            name={groupMode ? 'person-outline' : 'people-outline'}
            size={20}
            color={colors.accentLight}
          />
          <Text style={styles.modeText}>{groupMode ? 'Message one person' : 'New group'}</Text>
        </TouchableOpacity>
      )}

      {groupMode && !addMode && (
        <TextInput
          style={styles.input}
          placeholder="Group name (optional)"
          placeholderTextColor={colors.textFaint}
          value={groupName}
          onChangeText={setGroupName}
          maxLength={60}
        />
      )}

      {groupMode && selected.length > 0 && (
        <Text style={styles.selectedText} numberOfLines={2}>
          {selected.map(u => u.username).join(', ')}
        </Text>
      )}

      <TextInput
        style={styles.input}
        placeholder="Search people"
        placeholderTextColor={colors.textFaint}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
      />

      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.accent} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={item => item._id}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            !query.trim() && list.length > 0 ? <Text style={styles.section}>SUGGESTED</Text> : null
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {query.trim() ? 'No one found' : 'Search for someone to message'}
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.userRow} onPress={() => handlePress(item)}>
              <Image source={avatarSource(item.profilePicture)} style={styles.avatar} />
              <Text style={styles.username}>{item.username}</Text>
              {groupMode && (
                <Ionicons
                  name={isSelected(item) ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={isSelected(item) ? colors.accent : colors.textFaint}
                />
              )}
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
};

export default NewChatScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  action: { color: colors.accentLight, fontSize: 16, fontWeight: '600' },
  actionDisabled: { opacity: 0.4 },
  modeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  modeText: { color: colors.accentLight, fontSize: 15, marginLeft: 8 },
  input: {
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
    fontSize: 15,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceRaised,
  },
  selectedText: { color: colors.textSecondary, fontSize: 13, marginBottom: 10 },
  section: { color: colors.textFaint, fontSize: 12, fontWeight: '600', marginVertical: 6 },
  userRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 12, backgroundColor: colors.surfaceRaised },
  username: { flex: 1, fontSize: 15, color: colors.textPrimary },
  emptyText: { marginTop: 24, textAlign: 'center', color: colors.textSecondary },
});
