import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
  memo,
} from 'react';
import {
  View,
  Text,
  ActivityIndicator,
  Image,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Animated,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';
import logger from '@instachat/shared/src/utils/logger';
import { reelStreamUrl, isHlsUrl } from '@instachat/shared/src/utils/reelSource';
import { styles } from './ReelsScreen.styles';

/* ======================================================
   FORMAT COUNTS
====================================================== */
export const formatCount = (count = 0) => {
  if (count < 1000) return String(count);

  if (count >= 1_000_000) {
    return (count / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  }

  return (count / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
};

/* ======================================================
   SINGLE REEL
====================================================== */
const ReelItem = memo((props) => {
  const {
    item,
    isActive,
    isScreenFocused,
    currentUserId,
    bottomInset,
    onLike,
    onUserPress,
    onCommentPress,
    onSharePress,
    onOptionsPress,
    onFollowPress,
  } = props;

  const videoRef = useRef(null);
  const lastTap = useRef(0);
  const timeoutRef = useRef(null);

  const heartScale = useRef(new Animated.Value(0)).current;

  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  // The HLS stream failed: play the original MP4 instead.
  const [mp4Only, setMp4Only] = useState(false);
  const videoUri = reelStreamUrl(item, { mp4Only });

  const isOwnReel =
    currentUserId && item?.user?._id === currentUserId;

  const shouldPlay =
    isActive && isScreenFocused && !paused && loaded;

  /* =========================
     PLAY CONTROL
  ========================= */
  useEffect(() => {
    const control = async () => {
      try {
        if (!videoRef.current) return;

        if (shouldPlay) {
          await videoRef.current.playAsync();
        } else {
          await videoRef.current.pauseAsync();
        }
      } catch {}
    };

    control();
  }, [shouldPlay]);

  /* =========================
     CLEANUP
  ========================= */
  useEffect(() => {
    return () => {
      clearTimeout(timeoutRef.current);

      if (videoRef.current) {
        videoRef.current.pauseAsync().catch(() => {});
        videoRef.current.unloadAsync().catch(() => {});
      }
    };
  }, []);

  /* =========================
     RESET ON ITEM CHANGE
  ========================= */
  useEffect(() => {
    setPaused(false);
    setLoaded(false);
    setBuffering(true);
    setFailed(false);
    setMp4Only(false);
  }, [item?._id]);

  /* =========================
     TAP HANDLER
  ========================= */
  const handleTap = useCallback(() => {
    const now = Date.now();
    const delay = 300;

    if (now - lastTap.current < delay) {
      handleDoubleTap();
      lastTap.current = 0;
    } else {
      lastTap.current = now;

      timeoutRef.current = setTimeout(() => {
        if (lastTap.current !== 0) {
          setPaused((p) => !p);
        }
      }, delay);
    }
  }, []);

  /* =========================
     DOUBLE TAP
  ========================= */
  const handleDoubleTap = () => {
    Animated.sequence([
      Animated.spring(heartScale, {
        toValue: 1,
        useNativeDriver: true,
      }),
      Animated.timing(heartScale, {
        toValue: 0,
        duration: 400,
        delay: 200,
        useNativeDriver: true,
      }),
    ]).start();

    if (!item?.isLiked) {
      onLike(item._id);
    }
  };

  /* =========================
     PLAYBACK STATUS
  ========================= */
  const onPlaybackStatusUpdate = useCallback((status) => {
    if (status.isLoaded) {
      setBuffering(status.isBuffering);
    }

    if (status.error) {
      logger.error('Video error:', status.error);
    }
  }, []);

  return (
    <View style={styles.reelContainer}>
      <TouchableWithoutFeedback onPress={handleTap}>
        <View style={styles.videoWrapper}>
          <Video
            ref={videoRef}
            source={{ uri: videoUri }}
            style={styles.video}
            resizeMode={ResizeMode.COVER}
            isLooping
            shouldPlay={false}
            onPlaybackStatusUpdate={onPlaybackStatusUpdate}
            onLoad={() => setLoaded(true)}
            onError={(e) => {
              logger.debug(e);
              if (isHlsUrl(videoUri)) {
                setMp4Only(true);
                setLoaded(false);
                return;
              }
              setFailed(true);
              setBuffering(false);
            }}
          />

          {failed && (
            <View style={styles.errorContainer}>
              <Ionicons name="alert-circle-outline" size={40} color="rgba(255,255,255,0.6)" />
              <Text style={styles.errorText}>Couldn't load this video</Text>
            </View>
          )}

          {buffering && isActive && !failed && (
            <View style={styles.bufferingContainer}>
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}

          {paused && !failed && (
            <View style={styles.pausedContainer}>
              <Ionicons
                name="play"
                size={60}
                color="rgba(255,255,255,0.8)"
              />
            </View>
          )}

          <Animated.View
            style={[
              styles.doubleTapHeart,
              {
                transform: [{ scale: heartScale }],
                opacity: heartScale,
              },
            ]}
          >
            <Ionicons name="heart" size={100} color={colors.accentPink} />
          </Animated.View>
        </View>
      </TouchableWithoutFeedback>

      {/* ACTIONS - Right Side */}
      <View
        style={[
          styles.actionsContainer,
          { bottom: 80 + bottomInset },
        ]}
      >
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onLike(item._id)}
        >
          <Ionicons
            name={item.isLiked ? 'heart' : 'heart-outline'}
            size={32}
            color={item.isLiked ? colors.accentPink : '#fff'}
          />
          <Text style={styles.actionText}>
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onCommentPress(item._id, item.user?._id)}
        >
          <Ionicons
            name="chatbubble-outline"
            size={30}
            color="#fff"
          />
          <Text style={styles.actionText}>
            {formatCount(item.commentsCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onSharePress(item)}
        >
          <Ionicons
            name="paper-plane-outline"
            size={30}
            color="#fff"
          />
          <Text style={styles.actionText}>
            {formatCount(item.shareCount || 0)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onOptionsPress(item)}
        >
          <Ionicons
            name="ellipsis-vertical"
            size={24}
            color="#fff"
          />
        </TouchableOpacity>
      </View>

      {/* BOTTOM INFO */}
      <View
        style={[
          styles.bottomOverlay,
          { bottom: 60 + bottomInset },
        ]}
      >
        <TouchableOpacity
          style={styles.userRow}
          onPress={() => onUserPress(item.user)}
        >
          <Image
            source={avatarSource(item.user?.profilePicture)}
            style={styles.avatar}
          />

          <Text style={styles.username}>
            {item.user?.username || 'user'}
          </Text>

          {!isOwnReel && !item.user?.isFollowing && (
            <TouchableOpacity
              style={styles.followButton}
              onPress={() => onFollowPress(item.user)}
            >
              <Text style={styles.followText}>Follow</Text>
            </TouchableOpacity>
          )}
        </TouchableOpacity>

        {!!item.caption && (
          <Text style={styles.caption} numberOfLines={2}>
            {item.caption}
          </Text>
        )}

        {/* Audio info - Instagram style */}
        {item.audioName && (
          <View style={styles.audioRow}>
            <Ionicons name="musical-notes" size={14} color="#fff" />
            <Text style={styles.audioText} numberOfLines={1}>
              {item.audioName || 'Original audio'}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
});

export default ReelItem;
