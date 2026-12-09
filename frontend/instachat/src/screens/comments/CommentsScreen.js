import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  useLayoutEffect,
} from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Image,
  Keyboard,
  Animated,
  Alert,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRoute, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useSelector } from 'react-redux';
import { getComments, addComment } from '@instachat/shared/src/api/Comments.api';
import { getReelComments, addReelComment } from '@instachat/shared/src/api/reels.api';
import { deleteComment } from '@instachat/shared/src/api/Posts.api';
import ReportModal from '../../components/ReportModal';
import { ROUTES } from '../../navigation/routes.constants';
import { avatarSource } from '../../utils/avatar';
import logger from '@instachat/shared/src/utils/logger';
import colors from '../../theme/colors';
import { styles } from './CommentsScreen.styles';
import usePullToRefresh from '../../hooks/usePullToRefresh';


const CommentsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { user: currentUser } = useSelector(state => state.auth);

  // ✅ Support both posts and reels
  // ownerId: the post's/reel's author, who may delete any comment on it.
  const { postId, reelId, type = 'post', ownerId } = route.params || {};
  const contentId = type === 'reel' ? reelId : postId;

  const [comments, setComments] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [reportingId, setReportingId] = useState(null);

  const inputRef = useRef(null);
  const flatListRef = useRef(null);
  const keyboardHeight = useRef(new Animated.Value(0)).current;

  /* ====================================================
     1️⃣ FIX: REMOVE WHITE NAVIGATION HEADER
  ==================================================== */
  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: false,
    });
  }, [navigation]);

  /* ====================================================
     2️⃣ FIX: KEYBOARD GAP (ANDROID VS IOS)
  ==================================================== */
  useEffect(() => {
    if (Platform.OS === 'android') {
      return; 
    }

    const showListener = Keyboard.addListener('keyboardWillShow', (e) => {
      Animated.timing(keyboardHeight, {
        toValue: e.endCoordinates.height - insets.bottom,
        duration: e.duration,
        useNativeDriver: false,
      }).start();
    });

    const hideListener = Keyboard.addListener('keyboardWillHide', (e) => {
      Animated.timing(keyboardHeight, {
        toValue: 0,
        duration: e.duration,
        useNativeDriver: false,
      }).start();
    });

    return () => {
      showListener.remove();
      hideListener.remove();
    };
  }, [insets.bottom]);

  /* =========================
     FETCH COMMENTS
  ========================= */
  const loadComments = useCallback(async () => {
    if (!contentId) return;

    try {
      setLoading(true);
      
      let res;
      if (type === 'reel') {
        res = await getReelComments(contentId);
      } else {
        res = await getComments(contentId);
      }
      
      setComments(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      logger.error('Failed to load comments:', err?.message);
    } finally {
      setLoading(false);
    }
  }, [contentId, type]);
  const { refreshing, onRefresh } = usePullToRefresh(loadComments);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  /* =========================
     ADD COMMENT
  ========================= */
  const handleSend = async () => {
    if (!input.trim() || sending || !contentId) return;

    const commentText = input.trim();
    setInput('');

    try {
      setSending(true);
      
      if (type === 'reel') {
        await addReelComment(contentId, commentText);
      } else {
        await addComment(contentId, commentText);
      }
      
      await loadComments();
      
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 300);
    } catch (err) {
      logger.error('Failed to add comment:', err?.message);
      setInput(commentText);
    } finally {
      setSending(false);
    }
  };

  /* =========================
     DELETE / REPORT (LONG PRESS)
  ========================= */
  const handleCommentOptions = (item) => {
    const isAuthor = item?.user?._id === currentUser?._id;
    const canDelete = isAuthor || (!!ownerId && ownerId === currentUser?._id);
    const options = [];

    if (canDelete) {
      options.push({
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteComment(item._id);
            setComments(prev => prev.filter(c => c._id !== item._id));
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || 'Failed to delete comment');
          }
        },
      });
    }
    if (!isAuthor) {
      options.push({ text: 'Report', onPress: () => setReportingId(item._id) });
    }
    options.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert('Comment', '', options);
  };

  /* =========================
     NAVIGATE TO PROFILE
  ========================= */
  const handleUserPress = useCallback((userId, username) => {
    if (!userId && !username) return;

    if (userId === currentUser?._id || username === currentUser?.username) {
      navigation.navigate(ROUTES.MAIN_TAB, { screen: 'PROFILE' });
    } else {
      navigation.navigate(ROUTES.USER_PROFILE, { userId, username });
    }
  }, [navigation, currentUser]);

  /* =========================
     FORMAT TIME
  ========================= */
  const formatTime = (dateString) => {
    if (!dateString) return '';
    
    const now = new Date();
    const date = new Date(dateString);
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'now';
    if (diffMins < 60) return `${diffMins}m`;
    if (diffHours < 24) return `${diffHours}h`;
    if (diffDays < 7) return `${diffDays}d`;
    return `${Math.floor(diffDays / 7)}w`;
  };

  /* =========================
     RENDER COMMENT ITEM
  ========================= */
  const renderItem = ({ item }) => (
    <TouchableOpacity
      style={styles.commentRow}
      activeOpacity={0.8}
      onLongPress={() => handleCommentOptions(item)}
      delayLongPress={300}
    >
      <TouchableOpacity 
        onPress={() => handleUserPress(item?.user?._id, item?.user?.username)} 
        activeOpacity={0.7}
      >
        <Image
          source={avatarSource(item?.user?.profilePicture)}
          style={styles.avatar}
        />
      </TouchableOpacity>

      <View style={styles.commentContent}>
        <View style={styles.commentHeader}>
          <TouchableOpacity 
            onPress={() => handleUserPress(item?.user?._id, item?.user?.username)} 
            activeOpacity={0.7}
          >
            <Text style={styles.username}>{item?.user?.username || 'User'}</Text>
          </TouchableOpacity>
          <Text style={styles.timeText}>{formatTime(item?.createdAt)}</Text>
        </View>

        <Text style={styles.commentText}>{item?.content ?? item?.text}</Text>

        <TouchableOpacity style={styles.replyBtn}>
          <Text style={styles.replyText}>Reply</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.likeBtn}>
        <Ionicons name="heart-outline" size={14} color="#888" />
        {item?.likesCount > 0 && <Text style={styles.likeCount}>{item.likesCount}</Text>}
      </TouchableOpacity>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      
      {/* Handle Bar */}
      <View style={styles.handleContainer}>
        <View style={styles.handle} />
      </View>

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Comments</Text>
      </View>

      {/* Comments List */}
      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : (
        <FlatList
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
          ref={flatListRef}
          data={comments}
          keyExtractor={(item) => item._id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No comments yet</Text>
              <Text style={styles.emptySubtitle}>Start the conversation.</Text>
            </View>
          }
        />
      )}

      {/* Input Bar */}
      <Animated.View 
        style={[
          styles.inputBar, 
          { 
            paddingBottom: Math.max(insets.bottom, 12),
            marginBottom: keyboardHeight,
          }
        ]}
      >
        <Image
          source={avatarSource(currentUser?.profilePicture)}
          style={styles.inputAvatar}
        />

        <View style={styles.inputWrapper}>
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder="Add a comment..."
            placeholderTextColor="#666"
            value={input}
            onChangeText={setInput}
            multiline
            maxLength={500}
            blurOnSubmit={false}
          />
        </View>

        {input.trim() ? (
          <TouchableOpacity onPress={handleSend} disabled={sending} style={styles.sendBtn}>
            {sending ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Ionicons name="arrow-up-circle" size={32} color={colors.accent} />
            )}
          </TouchableOpacity>
        ) : null}
      </Animated.View>

      <ReportModal
        visible={!!reportingId}
        onClose={() => setReportingId(null)}
        targetType="comment"
        targetId={reportingId}
      />
    </View>
  );
};

export default CommentsScreen;
