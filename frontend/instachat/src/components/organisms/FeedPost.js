import React, { useRef, useState, useEffect, memo } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Pressable,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Animated,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSelector } from 'react-redux';

import {
  likePost,
  deletePost,
  toggleSavePost,
  updatePost,
} from '@instachat/shared/src/api/Posts.api';
import { ROUTES } from '../../navigation/routes.constants';
import { getSocket } from '@instachat/shared/src/services/socket';
import colors from '../../theme/colors';
import ReportModal from '../ReportModal';
import ShareSheet from '../organisms/ShareSheet';
import { avatarSource } from '../../utils/avatar';
import PostImage from '../atoms/PostImage';
import { tapLight } from '../../utils/haptics';

const formatCount = (n) => {
  const num = Number(n) || 0;
  if (num >= 1000000) return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(num);
};

const timeAgo = (dateString) => {
  if (!dateString) return '';
  const seconds = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 4) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
};

const { width } = Dimensions.get('window');
const CARD_WIDTH = width - 24;
const MEDIA_HEIGHT = CARD_WIDTH * 1.25;

// Instagram-style global mute
let globalMute = true;

const FeedPost = ({ post, isVisible = true, onPostDeleted }) => {
  const navigation = useNavigation();
  const videoRef = useRef(null);
  const lastTapRef = useRef(0);
  const heartAnim = useRef(new Animated.Value(0)).current;

  const currentUserId = useSelector(
    state => state.auth?.user?._id
  );

  const user = post?.user || {};

  // Reposts have no media/caption of their own: show the original's,
  // with a "Reposted from" line. The server sets repostUnavailable when
  // the original's author is private/blocked for this viewer.
  const original = post?.repostOf || null;
  const isReelRepost = !!original && post?.repostOfModel === 'Reel';
  const media =
    (original
      ? isReelRepost
        ? { type: 'video', variants: { original: original.videoUrl } }
        : original.media
      : post?.media) || {};
  const mediaUrl = media?.variants?.original;
  // The post's own caption can be edited in place (not a repost's: the
  // caption shown there is the original's).
  const [ownCaption, setOwnCaption] = useState(post?.caption || '');
  const [editedAt, setEditedAt] = useState(post?.editedAt || null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  useEffect(() => {
    setOwnCaption(post?.caption || '');
    setEditedAt(post?.editedAt || null);
  }, [post?.caption, post?.editedAt]);
  const caption = original ? original.caption : ownCaption;

  /* =========================
     LIKE STATE (SOURCE OF TRUTH)
  ========================= */
  const backendLiked = !!post?.isLiked;

  const [liked, setLiked] = useState(backendLiked);
  const [likesCount, setLikesCount] = useState(post?.likesCount || 0);
  const [saved, setSaved] = useState(!!post?.isSaved);

  /* =========================
     VIDEO STATE
  ========================= */
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(globalMute);

  /* =========================
     MENU STATE
  ========================= */
  const [menuVisible, setMenuVisible] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showShare, setShowShare] = useState(false);

  /* =========================
     SYNC ON FEED UPDATE
  ========================= */
  useEffect(() => {
    setLiked(backendLiked);
    setLikesCount(post?.likesCount || 0);
  }, [backendLiked, post?.likesCount]);

  /* =========================
     REAL-TIME LIKE (SOCKET)
  ========================= */
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handler = data => {
      if (data.postId !== post._id) return;

      setLikesCount(data.likesCount);
      if (data.userId === currentUserId) {
        setLiked(data.liked);
      }
    };

    socket.on('post_like_updated', handler);
    return () => socket.off('post_like_updated', handler);
  }, [post._id, currentUserId]);

  /* =========================
     AUTO PLAY / PAUSE (SCROLL)
  ========================= */
  useEffect(() => {
    if (media.type !== 'video' || !videoRef.current) return;

    if (isVisible) {
      videoRef.current.playAsync().catch(() => {});
      setIsPlaying(true);
    } else {
      videoRef.current.pauseAsync().catch(() => {});
      setIsPlaying(false);
    }
  }, [isVisible, media.type]);

  /* =========================
     LIKE HANDLER
  ========================= */
  const handleLike = async () => {
    const nextLiked = !liked;

    if (nextLiked) tapLight();
    setLiked(nextLiked);
    setLikesCount(c => (nextLiked ? c + 1 : Math.max(0, c - 1)));

    try {
      const res = await likePost(post._id);
      setLiked(res.data.liked);
      setLikesCount(res.data.likesCount);
    } catch {
      setLiked(backendLiked);
      setLikesCount(post?.likesCount || 0);
    }
  };

  /* =========================
     SAVE HANDLER
  ========================= */
  const handleSave = async () => {
    setSaved(v => !v);
    try {
      await toggleSavePost(post._id);
    } catch {
      setSaved(v => !v);
    }
  };

  /* =========================
     DOUBLE TAP LIKE
  ========================= */
  const handleDoubleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      lastTapRef.current = 0;
      // Big heart over the photo; a double tap only ever likes.
      heartAnim.setValue(0);
      Animated.sequence([
        Animated.spring(heartAnim, { toValue: 1, friction: 4, useNativeDriver: true }),
        Animated.timing(heartAnim, { toValue: 0, duration: 250, delay: 350, useNativeDriver: true }),
      ]).start();
      if (!liked) handleLike();
      else tapLight();
      return;
    }
    lastTapRef.current = now;
  };

  /* =========================
     VIDEO CONTROLS
  ========================= */
  const togglePlay = async () => {
    if (!videoRef.current) return;

    if (isPlaying) {
      await videoRef.current.pauseAsync();
      setIsPlaying(false);
    } else {
      await videoRef.current.playAsync();
      setIsPlaying(true);
    }
  };

  const toggleMute = () => {
    globalMute = !globalMute;
    setIsMuted(globalMute);

    // Android safety: resume playback
    if (isVisible && videoRef.current) {
      videoRef.current.playAsync().catch(() => {});
      setIsPlaying(true);
    }
  };

  /* =========================
     NAVIGATION
  ========================= */
  const openProfile = () => {
    // Own profile → switch to Profile tab
    if (user?._id === currentUserId) {
      navigation.navigate(ROUTES.MAIN_TAB, {
        screen: ROUTES.PROFILE,
      });
      return;
    }

    // Other user → must have username
    if (!user?.username) return;

    navigation.navigate(ROUTES.USER_PROFILE, {
      username: user.username,
    });
  };

  const openComments = () => {
    navigation.navigate(ROUTES.COMMENTS, {
      postId: post._id,
      ownerId: user._id,
    });
  };

  /* =========================
     MENU HANDLERS
  ========================= */
  const openMenu = () => {
    setMenuVisible(true);
  };

  const closeMenu = () => {
    setMenuVisible(false);
  };

  const handleDeletePress = () => {
    closeMenu();

    Alert.alert(
      'Delete post?',
      'Are you sure you want to delete this post? This action cannot be undone.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            try {
              await deletePost(post._id);
              onPostDeleted?.(post._id);
            } catch {
              Alert.alert('Error', 'Failed to delete post');
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  };

  const isOwnPost = user._id === currentUserId;

  const handleEditPress = () => {
    closeMenu();
    setDraft(ownCaption);
    setTimeout(() => setEditing(true), 300);
  };

  const saveEdit = async () => {
    if (!mediaUrl && !draft.trim()) {
      Alert.alert('Empty post', 'A text post needs some text.');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await updatePost(post._id, { caption: draft });
      setOwnCaption(res.data?.caption ?? draft.trim());
      setEditedAt(res.data?.editedAt || new Date().toISOString());
      setEditing(false);
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to save changes');
    } finally {
      setSavingEdit(false);
    }
  };

  const openOriginalProfile = () => {
    const username = original?.user?.username;
    if (username) navigation.navigate(ROUTES.USER_PROFILE, { username });
  };

  // Nothing to show at all (no media, no text, not a repost).
  if (isDeleting || (!mediaUrl && !caption && !post?.repostUnavailable)) return null;

  return (
    <View style={styles.container}>
      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.userInfo} onPress={openProfile}>
          <Image
            source={avatarSource(user.profilePicture)}
            style={styles.avatar}
          />
          <View>
            <View style={styles.usernameRow}>
              <Text style={styles.username}>
                {user.username || 'User'}
              </Text>
              {!!user.isVerified && (
                <Ionicons
                  name="checkmark-circle"
                  size={14}
                  color={colors.accent}
                  style={styles.verifiedBadge}
                />
              )}
            </View>
            {!!post.location && (
              <Text style={styles.location}>{post.location}</Text>
            )}
          </View>
        </TouchableOpacity>

        <TouchableOpacity onPress={openMenu}>
          <Ionicons
            name="ellipsis-horizontal"
            size={20}
            color={colors.textSecondary}
          />
        </TouchableOpacity>
      </View>

      {/* REPOST ATTRIBUTION */}
      {!!original && (
        <TouchableOpacity style={styles.repostBanner} onPress={openOriginalProfile}>
          <Ionicons name="repeat" size={14} color={colors.textSecondary} />
          <Text style={styles.repostText}>
            Reposted from{' '}
            <Text style={styles.repostUser}>@{original.user?.username || 'user'}</Text>
          </Text>
        </TouchableOpacity>
      )}

      {post.repostUnavailable && (
        <View style={styles.unavailable}>
          <Ionicons name="lock-closed-outline" size={22} color={colors.textFaint} />
          <Text style={styles.unavailableText}>
            This content isn't available. The account may be private or no longer exists.
          </Text>
        </View>
      )}

      {/* TEXT-ONLY POST */}
      {!mediaUrl && !!caption && !post.repostUnavailable && (
        <Text style={styles.textOnly}>{caption}</Text>
      )}

      {/* MEDIA */}
      {!!mediaUrl && (
      <Pressable onPress={handleDoubleTap} accessibilityHint="Double-tap to like">
        <View style={styles.mediaContainer}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.doubleTapHeart,
              {
                opacity: heartAnim,
                transform: [{ scale: heartAnim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
              },
            ]}
          >
            <Ionicons name="heart" size={96} color="#fff" />
          </Animated.View>
          {media.type === 'image' && (
            <PostImage media={media} style={styles.media} />
          )}

          {media.type === 'video' && (
            <TouchableOpacity
              style={styles.media}
              activeOpacity={1}
              onPress={togglePlay}
            >
              <Video
                ref={videoRef}
                source={{ uri: mediaUrl }}
                style={styles.media}
                resizeMode={ResizeMode.COVER}
                isLooping
                isMuted={isMuted}
                shouldPlay={false}
              />

              {!isPlaying && (
                <View style={styles.playOverlay}>
                  <Ionicons name="play" size={48} color="#fff" />
                </View>
              )}

              <TouchableOpacity
                style={styles.muteButton}
                onPress={toggleMute}
              >
                <Ionicons
                  name={isMuted ? 'volume-mute' : 'volume-high'}
                  size={18}
                  color="#fff"
                />
              </TouchableOpacity>
            </TouchableOpacity>
          )}
        </View>
      </Pressable>
      )}

      {/* ACTIONS */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.actionBtn} onPress={handleLike}>
          <Ionicons
            name={liked ? 'heart' : 'heart-outline'}
            size={22}
            color={liked ? colors.accentPink : colors.textSecondary}
          />
          <Text style={[styles.actionText, liked && styles.actionTextLiked]}>
            {formatCount(likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={openComments}>
          <Ionicons
            name="chatbubble-outline"
            size={20}
            color={colors.textSecondary}
          />
          <Text style={styles.actionText}>{post.commentsCount || ''}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={() => setShowShare(true)}>
          <Ionicons
            name="paper-plane-outline"
            size={20}
            color={colors.textSecondary}
          />
        </TouchableOpacity>

        <View style={{ flex: 1 }} />

        <TouchableOpacity onPress={handleSave}>
          <Ionicons
            name={saved ? 'bookmark' : 'bookmark-outline'}
            size={20}
            color={saved ? colors.accent : colors.textSecondary}
          />
        </TouchableOpacity>
      </View>

      {/* FOOTER */}
      <View style={styles.footer}>
        <Text style={styles.likes}>
          {formatCount(likesCount)} {likesCount === 1 ? 'like' : 'likes'}
        </Text>

        {!!caption && !!mediaUrl && (
          <Text style={styles.caption}>
            <Text style={styles.username}>
              {(original?.user?.username || user.username)}{' '}
            </Text>
            {caption}
          </Text>
        )}

        {post.commentsCount > 0 && (
          <TouchableOpacity onPress={openComments}>
            <Text style={styles.viewComments}>View all comments</Text>
          </TouchableOpacity>
        )}

        {!!post.createdAt && (
          <Text style={styles.timestamp}>
            {timeAgo(post.createdAt)}
            {editedAt ? ' · Edited' : ''}
          </Text>
        )}
      </View>

      {/* MENU MODAL */}
      <Modal
        transparent
        visible={menuVisible}
        animationType="fade"
        onRequestClose={closeMenu}
      >
        <Pressable style={styles.menuBackdrop} onPress={closeMenu}>
          <View
            style={styles.menuSheet}
            onStartShouldSetResponder={() => true}
          >
            {isOwnPost ? (
              <>
                {!original && (
                  <>
                    <TouchableOpacity style={styles.menuItem} onPress={handleEditPress}>
                      <Text style={styles.menuText}>Edit</Text>
                    </TouchableOpacity>
                    <View style={styles.menuDivider} />
                  </>
                )}
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={handleDeletePress}
                >
                  <Text style={[styles.menuText, styles.deleteText]}>
                    Delete
                  </Text>
                </TouchableOpacity>
                <View style={styles.menuDivider} />
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    closeMenu();
                    setTimeout(() => setShowReport(true), 300);
                  }}
                >
                  <Text style={[styles.menuText, { color: colors.danger }]}>Report</Text>
                </TouchableOpacity>
                <View style={styles.menuDivider} />
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={closeMenu}
                >
                  <Text style={styles.menuText}>Unfollow</Text>
                </TouchableOpacity>
                <View style={styles.menuDivider} />
              </>
            )}
            <TouchableOpacity
              style={styles.menuItem}
              onPress={closeMenu}
            >
              <Text style={styles.menuText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* EDIT CAPTION */}
      <Modal
        transparent
        visible={editing}
        animationType="fade"
        onRequestClose={() => !savingEdit && setEditing(false)}
      >
        <KeyboardAvoidingView
          style={styles.menuBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.menuSheet, styles.editSheet]}>
            <Text style={styles.editTitle}>Edit caption</Text>
            <TextInput
              style={styles.editInput}
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={2200}
              autoFocus
              placeholder="Write a caption…"
              placeholderTextColor={colors.textFaint}
            />
            <View style={styles.editActions}>
              <TouchableOpacity onPress={() => setEditing(false)} disabled={savingEdit}>
                <Text style={styles.editCancel}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={saveEdit} disabled={savingEdit}>
                <Text style={styles.editSave}>{savingEdit ? 'Saving…' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* REPORT MODAL */}
      <ReportModal
        visible={showReport}
        onClose={() => setShowReport(false)}
        targetType="post"
        targetId={post._id}
      />

      {/* SHARE SHEET */}
      <ShareSheet
        visible={showShare}
        onClose={() => setShowShare(false)}
        contentType="post"
        contentId={post._id}
        contentPreview={{
          image: media?.variants?.original,
          caption: post.caption,
        }}
      />
    </View>
  );
};

export default memo(FeedPost);

/* =========================
   STYLES
========================= */
const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginHorizontal: 12,
    marginBottom: 16,
    overflow: 'hidden',
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
  },

  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    marginRight: 8,
  },

  username: {
    color: colors.textPrimary,
    fontWeight: '600',
  },

  usernameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  verifiedBadge: {
    marginLeft: 4,
  },

  location: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 1,
  },

  repostBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  repostText: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  repostUser: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  unavailable: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 32,
    paddingHorizontal: 24,
    backgroundColor: colors.surfaceRaised,
  },
  unavailableText: {
    color: colors.textFaint,
    fontSize: 13,
    textAlign: 'center',
  },
  textOnly: {
    color: colors.textPrimary,
    fontSize: 16,
    lineHeight: 22,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },

  mediaContainer: {
    width: '100%',
    height: MEDIA_HEIGHT,
    backgroundColor: colors.surfaceRaised,
  },

  doubleTapHeart: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },

  media: {
    width: '100%',
    height: '100%',
  },

  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },

  muteButton: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 6,
    borderRadius: 20,
  },

  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 4,
  },

  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 6,
  },

  actionText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },

  actionTextLiked: {
    color: colors.accentPink,
  },

  footer: {
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 12,
  },

  likes: {
    color: colors.textPrimary,
    fontWeight: '600',
    marginBottom: 4,
  },

  caption: {
    color: colors.textPrimary,
    lineHeight: 18,
  },

  viewComments: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },

  timestamp: {
    color: colors.textFaint,
    fontSize: 11,
    marginTop: 6,
  },

  // Menu Modal Styles
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },

  menuSheet: {
    backgroundColor: colors.surfaceRaised,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 20,
  },

  menuItem: {
    paddingVertical: 16,
    paddingHorizontal: 20,
    alignItems: 'center',
  },

  menuText: {
    color: colors.textPrimary,
    fontSize: 16,
  },

  deleteText: {
    color: colors.danger,
    fontWeight: '600',
  },

  menuDivider: {
    height: 0.5,
    backgroundColor: colors.border,
  },

  editSheet: { paddingHorizontal: 16, paddingTop: 16 },
  editTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '600', marginBottom: 12 },
  editInput: {
    minHeight: 90,
    maxHeight: 220,
    color: colors.textPrimary,
    fontSize: 15,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 10,
    textAlignVertical: 'top',
    backgroundColor: colors.surface,
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 24,
    paddingVertical: 14,
  },
  editCancel: { color: colors.textSecondary, fontSize: 15 },
  editSave: { color: colors.accentLight, fontSize: 15, fontWeight: '600' },
});
