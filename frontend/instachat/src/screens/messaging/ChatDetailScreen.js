import { SafeAreaView } from 'react-native-safe-area-context';
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Image,
  Alert,
  Modal,
  Pressable,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { useDispatch, useSelector } from 'react-redux';
import * as ImagePicker from 'expo-image-picker';
import {
  fetchMessages,
  fetchOlderMessages,
  sendMessage,
  addMessage,
  messageDeleted,
  messageReactionUpdated,
  markChatRead,
  messagesDelivered,
  deleteMessage,
  reactToMessage,
  scheduleUnsend,
  UNSEND_UNDO_MS,
  refreshChat,
  chatRemoved,
} from '@instachat/shared/src/redux/slices/chatSlice';
import { chatTitle, otherParticipant, presenceLabel } from '@instachat/shared/src/utils/chatDisplay';
import { ROUTES } from '../../navigation/routes.constants';
import MessageBubble, { quotePreview } from '../../components/molecules/MessageBubble';
import MessageActionSheet from '../../components/molecules/MessageActionSheet';
import { Ionicons } from '@expo/vector-icons';
import {
  initSocket,
  joinChatRoom,
  leaveChatRoom,
  emitTyping,
  emitStopTyping,
} from '@instachat/shared/src/services/socket';
import { markChatRead as markChatReadApi, getChatDetails } from '@instachat/shared/src/api/Chat.api';
import api from '@instachat/shared/src/services/api';
import colors from '../../theme/colors';
import { uploadChatMedia } from '../../utils/uploadChatMedia';
import { avatarSource } from '../../utils/avatar';

const ChatDetailScreen = ({ route, navigation }) => {
  const {
    chatId,
    username = 'User',
    receiverId,
    profilePicture,
  } = route?.params || {};

  const dispatch = useDispatch();

  const flatListRef = useRef(null);
  const initializedRef = useRef(false);
  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [lightboxAttachment, setLightboxAttachment] = useState(null);
  const [actionTarget, setActionTarget] = useState(null); // { message, myReaction }
  const [replyingTo, setReplyingTo] = useState(null);
  const [unsendToast, setUnsendToast] = useState(null); // { undo }

  const { messages, loading, loadingOlder, hasMoreMessages } = useSelector(
    state => state.chat
  );
  const { user } = useSelector(state => state.auth);
  const chat = useSelector(state => state.chat.chats.find(c => c._id === chatId));
  const isGroup = !!(route?.params?.isGroup || chat?.isGroup);
  const title = isGroup ? chatTitle(chat, user?._id) || 'Group' : username;

  /* =========================
     VALIDATION
  ========================= */
  useEffect(() => {
    if (!chatId || (!isGroup && !receiverId)) {
      Alert.alert('Error', 'Invalid chat');
      navigation.goBack();
    }
  }, [chatId, receiverId, isGroup, navigation]);

  // Groups: make sure the members/name are loaded (deep link, new group).
  useEffect(() => {
    if (isGroup && chatId) dispatch(refreshChat(chatId));
  }, [isGroup, chatId, dispatch]);

  // 1-to-1: "Active now" / "Active 5 minutes ago", refreshed every minute.
  const [presence, setPresence] = useState('');
  useEffect(() => {
    if (isGroup || !chatId) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const res = await getChatDetails(chatId);
        if (alive) setPresence(presenceLabel(otherParticipant(res.data, user?._id)));
      } catch {
        if (alive) setPresence('');
      }
    };
    load();
    const timer = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [chatId, isGroup, user?._id]);

  /* =========================
     LOAD MESSAGES
  ========================= */
  useEffect(() => {
    if (!chatId || initializedRef.current) return;

    initializedRef.current = true;
    dispatch(fetchMessages(chatId));

    api.post(`/chats/${chatId}/read`).catch(() => {});

    joinChatRoom(chatId);

    return () => {
      initializedRef.current = false;
      leaveChatRoom(chatId);

      clearTimeout(typingTimeoutRef.current);
      if (isTypingRef.current) {
        isTypingRef.current = false;
        emitStopTyping(chatId);
      }
    };
  }, [chatId, dispatch]);

  /* =========================
     MARK NEW MESSAGES AS READ
     Runs whenever the message list changes — covers both opening the
     chat and new messages arriving while it's already open. Without
     this, the other participant's "seen" tick never updates once the
     initial history has been marked read.
  ========================= */
  useEffect(() => {
    if (chatId && messages.length > 0) {
      markChatReadApi(chatId).catch(() => {});
    }
  }, [messages, chatId]);

  /* =========================
     SOCKET EVENTS
  ========================= */
  useEffect(() => {
    // Only this chat's messages (others arrive for the inbox too).
    const onMessage = msg => {
      if (String(msg.chat) === chatId) dispatch(addMessage(msg));
    };
    const onDelete = payload => dispatch(messageDeleted(payload));

    // Fired when the other participant reads what I've sent in this chat.
    const onRead = (data) => {
      if (data.chatId === chatId) {
        dispatch(markChatRead({ readerId: data.readerId, myUserId: user?._id }));
      }
    };

    const onDelivered = (data) => {
      if (String(data.chatId) === chatId) dispatch(messagesDelivered(data));
    };

    const onTyping = () => setTyping(true);
    const onStopTyping = () => setTyping(false);
    const onReaction = (data) => {
      if (String(data.chatId) === chatId) dispatch(messageReactionUpdated(data));
    };
    const onGroupUpdated = (data) => {
      if (data.chatId === chatId) dispatch(refreshChat(chatId));
    };
    const onRemoved = (data) => {
      if (data.chatId !== chatId) return;
      dispatch(chatRemoved(chatId));
      Alert.alert('Removed', "You're no longer in this group.");
      navigation.navigate(ROUTES.CHAT_LIST);
    };

    // initSocket() resolves once the real connection is ready — reading
    // getSocket() synchronously here would often return null (the socket
    // is still awaiting its token lookup right after login/app boot),
    // silently skipping these listeners for the rest of this mount.
    let cancelled = false;
    let boundSocket = null;

    initSocket().then((socket) => {
      if (cancelled || !socket) return;
      boundSocket = socket;
      socket.on('message_received', onMessage);
      socket.on('message_deleted', onDelete);
      socket.on('messages_read', onRead);
      socket.on('messages_delivered', onDelivered);
      socket.on('typing', onTyping);
      socket.on('stop_typing', onStopTyping);
      socket.on('message_reaction', onReaction);
      socket.on('group_updated', onGroupUpdated);
      socket.on('removed_from_group', onRemoved);
    });

    return () => {
      cancelled = true;
      boundSocket?.off('message_received', onMessage);
      boundSocket?.off('message_deleted', onDelete);
      boundSocket?.off('messages_read', onRead);
      boundSocket?.off('messages_delivered', onDelivered);
      boundSocket?.off('typing', onTyping);
      boundSocket?.off('stop_typing', onStopTyping);
      boundSocket?.off('message_reaction', onReaction);
      boundSocket?.off('group_updated', onGroupUpdated);
      boundSocket?.off('removed_from_group', onRemoved);
    };
  }, [chatId, dispatch, user?._id, navigation]);

  /* =========================
     AUTO SCROLL
  ========================= */
  // Keyed on the newest message, not the count: loading older messages
  // at the top must not yank the view down to the bottom.
  const newestMessageId = messages[messages.length - 1]?._id;
  useEffect(() => {
    if (newestMessageId) {
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      });
    }
  }, [newestMessageId]);

  const loadOlder = () => {
    if (hasMoreMessages && !loadingOlder) dispatch(fetchOlderMessages(chatId));
  };

  // Only after the user drags: the initial programmatic scroll to the
  // bottom passes through the top region too.
  const userDraggedRef = useRef(false);
  const handleScroll = e => {
    if (userDraggedRef.current && e.nativeEvent.contentOffset.y < 200) {
      loadOlder();
    }
  };

  /* =========================
     TYPING (EMIT)
  ========================= */
  const stopTypingNow = () => {
    clearTimeout(typingTimeoutRef.current);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      emitStopTyping(chatId);
    }
  };

  const handleTextChange = (value) => {
    setText(value);

    if (!value.trim()) {
      stopTypingNow();
      return;
    }

    if (!isTypingRef.current) {
      isTypingRef.current = true;
      emitTyping(chatId);
    }

    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(stopTypingNow, 2000);
  };

  /* =========================
     ATTACHMENT (PICK)
  ========================= */
  const handlePickAttachment = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Please allow access to your media');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsEditing: false,
      quality: 1,
    });

    if (result.canceled || !result.assets?.length) return;

    setPendingAttachment(result.assets[0]);
  };

  /* =========================
     MESSAGE ACTIONS
  ========================= */
  useEffect(() => {
    if (!unsendToast) return undefined;
    const t = setTimeout(() => setUnsendToast(null), UNSEND_UNDO_MS);
    return () => clearTimeout(t);
  }, [unsendToast]);

  const handleReact = async (message, emoji) => {
    const result = await dispatch(reactToMessage({ messageId: message._id, emoji }));
    if (reactToMessage.rejected.match(result)) {
      Alert.alert('Failed', result.payload || 'Could not react');
    }
  };

  const handleUnsend = (message) => {
    if (replyingTo?._id === message._id) setReplyingTo(null);
    setUnsendToast({ undo: scheduleUnsend(dispatch, message._id) });
  };

  const handleUndoUnsend = () => {
    unsendToast?.undo();
    setUnsendToast(null);
  };

  const handleDeleteForMe = (message) => {
    dispatch(deleteMessage({ messageId: message._id, mode: 'me' }));
  };

  /* =========================
     SEND MESSAGE
  ========================= */
  const handleSend = async () => {
    if ((!text.trim() && !pendingAttachment) || sending || uploadingAttachment) return;

    const messageText = text.trim();
    stopTypingNow();

    let attachment;
    if (pendingAttachment) {
      setUploadingAttachment(true);
      try {
        const { key, mediaType } = await uploadChatMedia(pendingAttachment);
        attachment = { type: mediaType, originalKey: key };
      } catch {
        setUploadingAttachment(false);
        Alert.alert('Failed', 'Could not upload attachment');
        return;
      }
      setUploadingAttachment(false);
    }

    const replyTo = replyingTo?._id;
    setText('');
    setPendingAttachment(null);
    setReplyingTo(null);
    setSending(true);

    const result = await dispatch(
      sendMessage({
        chatId,
        receiverId: isGroup ? undefined : receiverId,
        text: messageText,
        attachment,
        replyTo,
      })
    );
    if (sendMessage.rejected.match(result)) {
      Alert.alert('Failed', result.payload || 'Message not sent');
      setText(messageText);
    }

    setSending(false);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={26} color="#fff" />
        </TouchableOpacity>

        {isGroup ? (
          <TouchableOpacity
            style={styles.groupHeader}
            onPress={() => navigation.navigate(ROUTES.GROUP_INFO, { chatId })}
            accessibilityLabel="Group details"
          >
            <View style={[styles.avatar, styles.groupIcon]}>
              <Ionicons name="people" size={18} color={colors.accentLight} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{title}</Text>
              {!!chat && (
                <Text style={styles.memberCount}>{chat.participants.length} members</Text>
              )}
            </View>
          </TouchableOpacity>
        ) : (
          <>
            <View>
              <Image
                source={avatarSource(profilePicture)}
                style={styles.avatar}
              />
              {presence === 'Active now' && <View style={styles.onlineDot} />}
            </View>

            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{username}</Text>
              {!!presence && <Text style={styles.memberCount}>{presence}</Text>}
            </View>
          </>
        )}
      </View>

      {/* BODY */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 70 : 0}
      >
        <View style={{ flex: 1 }}>
          {loading && messages.length === 0 ? (
            <ActivityIndicator
              style={{ flex: 1 }}
              color={colors.accent}
            />
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
              keyExtractor={item => item._id}
              renderItem={({ item, index }) => (
                <MessageBubble
                  message={item}
                  // Groups: name the sender above the first of their run.
                  senderName={
                    isGroup &&
                    (messages[index - 1]?.type === 'system' ||
                      (messages[index - 1]?.sender?._id || messages[index - 1]?.sender) !==
                        (item.sender?._id || item.sender))
                      ? item.sender?.username
                      : null
                  }
                  isOwnMessage={
                    (item.sender?._id || item.sender) ===
                    user._id
                  }
                  currentUserId={user._id}
                  onOpenAttachment={setLightboxAttachment}
                  onLongPress={(message, myReaction) => setActionTarget({ message, myReaction })}
                  onRemoveReaction={(message) => handleReact(message, null)}
                />
              )}
              onScrollBeginDrag={() => {
                userDraggedRef.current = true;
              }}
              onScroll={handleScroll}
              scrollEventThrottle={200}
              // Keeps the visible message in place when older ones are
              // prepended above it.
              maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
              ListHeaderComponent={
                loadingOlder ? (
                  <ActivityIndicator
                    style={{ paddingVertical: 12 }}
                    color={colors.accent}
                  />
                ) : null
              }
              contentContainerStyle={{
                padding: 12,
                paddingBottom: 20,
                flexGrow: 1,
              }}
              keyboardShouldPersistTaps="handled"
            />
          )}

          {typing && (
            <Text style={styles.typing}>typing…</Text>
          )}
        </View>

        {/* UNDO UNSEND */}
        {unsendToast && (
          <View style={styles.undoToast}>
            <Text style={styles.undoToastText}>Message unsent</Text>
            <TouchableOpacity onPress={handleUndoUnsend}>
              <Text style={styles.undoToastAction}>Undo</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* REPLYING TO */}
        {replyingTo && (
          <View style={styles.replyBar}>
            <View style={styles.replyBarBody}>
              <Text style={styles.replyBarTitle}>
                Replying to{' '}
                {(replyingTo.sender?._id || replyingTo.sender) === user._id
                  ? 'yourself'
                  : replyingTo.sender?.username || username}
              </Text>
              <Text style={styles.replyBarText} numberOfLines={1}>
                {quotePreview(replyingTo)}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setReplyingTo(null)}>
              <Ionicons name="close-circle" size={22} color={colors.textFaint} />
            </TouchableOpacity>
          </View>
        )}

        {/* ATTACHMENT PREVIEW */}
        {pendingAttachment && (
          <View style={styles.attachmentPreviewBar}>
            <Image
              source={{ uri: pendingAttachment.uri }}
              style={styles.attachmentPreviewThumb}
            />
            {pendingAttachment.type === 'video' && (
              <View style={styles.attachmentPreviewPlayBadge}>
                <Ionicons name="play" size={12} color="#fff" />
              </View>
            )}
            <Text style={styles.attachmentPreviewText} numberOfLines={1}>
              {uploadingAttachment ? 'Uploading…' : 'Ready to send'}
            </Text>
            <TouchableOpacity
              onPress={() => setPendingAttachment(null)}
              disabled={uploadingAttachment}
            >
              <Ionicons name="close-circle" size={22} color={colors.textFaint} />
            </TouchableOpacity>
          </View>
        )}

        {/* INPUT BAR */}
        <View style={styles.inputRow}>
          <TouchableOpacity
            style={styles.attachButton}
            onPress={handlePickAttachment}
            disabled={sending || uploadingAttachment}
          >
            <Ionicons name="image-outline" size={24} color={colors.textSecondary} />
          </TouchableOpacity>

          <TextInput
            style={styles.input}
            placeholder="Message…"
            placeholderTextColor={colors.textFaint}
            value={text}
            onChangeText={handleTextChange}
            multiline
            editable={!sending}
          />

          {(text.trim() || pendingAttachment) && (
            <TouchableOpacity
              onPress={handleSend}
              disabled={sending || uploadingAttachment}
            >
              {sending || uploadingAttachment ? (
                <ActivityIndicator color={colors.accent} />
              ) : (
                <Text style={styles.send}>Send</Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>

      <MessageActionSheet
        message={actionTarget?.message}
        isOwnMessage={
          (actionTarget?.message?.sender?._id || actionTarget?.message?.sender) === user._id
        }
        myReaction={actionTarget?.myReaction}
        onReact={handleReact}
        onReply={setReplyingTo}
        onUnsend={handleUnsend}
        onDeleteForMe={handleDeleteForMe}
        onClose={() => setActionTarget(null)}
      />

      {/* ATTACHMENT LIGHTBOX */}
      <Modal
        visible={!!lightboxAttachment}
        transparent
        animationType="fade"
        onRequestClose={() => setLightboxAttachment(null)}
      >
        <Pressable
          style={styles.lightboxBackdrop}
          onPress={() => setLightboxAttachment(null)}
        >
          <TouchableOpacity
            style={styles.lightboxClose}
            onPress={() => setLightboxAttachment(null)}
          >
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>

          <Pressable onPress={() => {}}>
            {lightboxAttachment?.type === 'video' ? (
              <Video
                source={{ uri: lightboxAttachment.variants?.original }}
                style={styles.lightboxMedia}
                resizeMode={ResizeMode.CONTAIN}
                useNativeControls
                shouldPlay
              />
            ) : (
              <Image
                source={{ uri: lightboxAttachment?.variants?.original }}
                style={styles.lightboxMedia}
                resizeMode="contain"
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
};

export default ChatDetailScreen;

/* =========================
   STYLES
========================= */
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },

  groupHeader: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  groupIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  memberCount: { color: colors.textSecondary, fontSize: 12, marginLeft: 10 },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#22c55e',
    borderWidth: 2,
    borderColor: colors.bg,
  },

  undoToast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
  },
  undoToastText: { color: colors.textPrimary, fontSize: 14 },
  undoToastAction: { color: colors.accentLight, fontSize: 14, fontWeight: '600' },

  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  replyBarBody: {
    flex: 1,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    paddingLeft: 8,
    marginRight: 8,
  },
  replyBarTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  replyBarText: { color: colors.textSecondary, fontSize: 13 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },

  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginHorizontal: 10,
    backgroundColor: colors.surfaceRaised,
  },

  name: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },

  typing: {
    color: colors.accent,
    fontSize: 13,
    paddingHorizontal: 20,
    paddingBottom: 8,
    fontStyle: 'italic',
  },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 8,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },

  attachButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 4,
    marginBottom: 4,
  },

  input: {
    flex: 1,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 16,
    maxHeight: 120,
  },

  send: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 12,
    marginBottom: 10,
  },

  attachmentPreviewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },

  attachmentPreviewThumb: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: colors.surface,
  },

  attachmentPreviewPlayBadge: {
    position: 'absolute',
    left: 12,
    top: 12,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  attachmentPreviewText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 13,
  },

  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  lightboxMedia: {
    width: '100%',
    height: '80%',
  },

  lightboxClose: {
    position: 'absolute',
    top: 50,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
});
