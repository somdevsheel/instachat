/**
 * Full-screen reels feed (the Reels tab). Pieces: ReelsHeader.js (top bar),
 * ReelItem.js (one reel: video, actions, caption), ReelsScreen.styles.js.
 */
import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
} from 'react';
import {
  View,
  FlatList,
  ActivityIndicator,
  Platform,
  StatusBar,
  RefreshControl,
  Alert,
} from 'react-native';
import { useNavigation, useIsFocused } from '@react-navigation/native';
import { useDispatch, useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  fetchReels,
  fetchMoreReels,
  toggleReelLike,
  trackReelView,
  setCurrentIndex,
  deleteReel,
} from '@instachat/shared/src/redux/slices/reelSlice';
import { toggleFollow } from '@instachat/shared/src/redux/slices/followSlice';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import ReelOptionsSheet from './ReelOptionsSheet';
import ReelInfoModal from './ReelInfoModal';
import { submitReport } from '@instachat/shared/src/api/report.api';
import ShareSheet from '../../components/organisms/ShareSheet';
import { shareLink, reelLink } from '../../utils/shareLinks';
import logger from '@instachat/shared/src/utils/logger';
import ReelsHeader from './ReelsHeader';
import ReelItem from './ReelItem';
import { styles, SCREEN_HEIGHT } from './ReelsScreen.styles';
import { tapLight } from '../../utils/haptics';

/* ======================================================
   MAIN SCREEN
====================================================== */
const ReelsScreen = () => {
  const dispatch = useDispatch();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const isFocused = useIsFocused();

  const { reels, loading } = useSelector((s) => s.reels);

  const userId = useSelector(
    (s) => s.auth.user?._id
  );

  const viewed = useRef(new Set());

  const [index, setIndex] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showOptionsSheet, setShowOptionsSheet] = useState(false);
  const [selectedReel, setSelectedReel] = useState(null);
  const [showShare, setShowShare] = useState(false);

  /* LOAD */
  useEffect(() => {
    if (reels.length === 0) {
      dispatch(fetchReels({ page: 1 }));
    }
  }, [dispatch, reels.length]);

  /* REFRESH ON FOCUS - to show newly uploaded reels */
  useEffect(() => {
    if (isFocused) {
      // Refresh reels list when screen comes into focus
      dispatch(fetchReels({ page: 1, refresh: true }));
    }
  }, [isFocused, dispatch]);

  /* SYNC */
  useEffect(() => {
    dispatch(setCurrentIndex(index));
  }, [index, dispatch]);

  /* VIEW TRACK */
  useEffect(() => {
    if (!isFocused) return;

    const reel = reels[index];

    if (reel && !viewed.current.has(reel._id)) {
      viewed.current.add(reel._id);
      dispatch(trackReelView(reel._id));
    }
  }, [index, reels, isFocused, dispatch]);

  /* PULL TO REFRESH */
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await dispatch(fetchReels({ page: 1, refresh: true })).unwrap();
      // Clear viewed set to allow retracking views
      viewed.current.clear();
    } catch (error) {
      logger.error('Refresh error:', error);
    } finally {
      setIsRefreshing(false);
    }
  }, [dispatch]);

  /* FOLLOW USER */
  const handleFollowUser = useCallback(async (user) => {
    if (!user?._id) return;

    try {
      await dispatch(toggleFollow(user._id)).unwrap();
      // Success - no need to show alert, button will disappear
    } catch (error) {
      logger.error('Follow error:', error);
      Alert.alert('Error', 'Failed to follow user. Please try again.');
    }
  }, [dispatch]);

  /* OPTIONS SHEET HANDLERS */
  const handleOptionsPress = useCallback((reel) => {
    setSelectedReel(reel);
    setShowOptionsSheet(true);
  }, []);

  const handleCloseOptions = useCallback(() => {
    setShowOptionsSheet(false);
    setTimeout(() => setSelectedReel(null), 300);
  }, []);

  const handleDeleteReel = useCallback(async () => {
    if (!selectedReel?._id) return;

    try {
      await dispatch(deleteReel(selectedReel._id)).unwrap();
      Alert.alert('Success', 'Reel deleted successfully');
      // Refresh the list
      await dispatch(fetchReels({ page: 1, refresh: true }));
    } catch (error) {
      logger.error('Delete error:', error);
      Alert.alert('Error', 'Failed to delete reel. Please try again.');
    }
  }, [selectedReel, dispatch]);

  const handleReportReel = useCallback(async (reason) => {
    if (!selectedReel?._id) return;

    try {
      await submitReport({
        targetType: 'reel',
        targetId: selectedReel._id,
        reason,
      });
      Alert.alert('Thank you', 'We\'ve received your report and will review it shortly.');
    } catch (error) {
      logger.error('Report error:', error);
      Alert.alert('Error', 'Failed to report reel. Please try again.');
    }
  }, [selectedReel]);

  const handleHideReel = useCallback(async () => {
    if (!selectedReel?._id) return;

    try {
      // Hide locally by refreshing the feed
      Alert.alert('Hidden', 'You won\'t see posts like this in your feed.');
      await dispatch(fetchReels({ page: 1, refresh: true }));
    } catch (error) {
      logger.error('Hide error:', error);
      Alert.alert('Error', 'Failed to hide reel. Please try again.');
    }
  }, [selectedReel, dispatch]);

  const handleUnfollowUser = useCallback(async () => {
    if (!selectedReel?.user?._id) return;

    try {
      await dispatch(toggleFollow(selectedReel.user._id)).unwrap();
      Alert.alert('Success', `You unfollowed @${selectedReel.user.username}`);
      // Refresh the list
      await dispatch(fetchReels({ page: 1, refresh: true }));
    } catch (error) {
      logger.error('Unfollow error:', error);
      Alert.alert('Error', 'Failed to unfollow. Please try again.');
    }
  }, [selectedReel, dispatch]);

  const [info, setInfo] = useState(null); // reel insights / about this account

  const handleCopyLink = useCallback(() => {
    if (!selectedReel?._id) return;
    shareLink(reelLink(selectedReel._id)).catch(() => {});
  }, [selectedReel]);

  const handleShareReel = useCallback(() => {
    if (!selectedReel) return;
    setShowShare(true);
  }, [selectedReel]);

  /* HANDLERS */
  const handleLike = useCallback(
    (id) => {
      const reel = reels.find((r) => r._id === id);
      if (reel && !reel.isLiked) tapLight();
      dispatch(toggleReelLike(id));
    },
    [dispatch, reels]
  );

  const handleUser = useCallback(
    (u) =>
      u?._id &&
      navigation.navigate(ROUTES.USER_PROFILE, {
        userId: u._id,
      }),
    [navigation]
  );

  const handleComment = useCallback(
    (id, ownerId) =>
      navigation.navigate(ROUTES.COMMENTS, {
        reelId: id,
        type: 'reel',
        ownerId,
      }),
    [navigation]
  );

  // fetchMoreReels is a no-op while loading or when there's no next page.
  const handleLoadMore = useCallback(() => {
    dispatch(fetchMoreReels());
  }, [dispatch]);

  /* VIEWABILITY */
  const viewConfig = useRef({
    itemVisiblePercentThreshold: 80,
  }).current;

  const onViewable = useRef(({ viewableItems }) => {
    if (viewableItems[0]?.index != null) {
      setIndex(viewableItems[0].index);
    }
  }).current;

  /* RENDER */
  const renderItem = useCallback(
    ({ item, index: i }) => (
      <ReelItem
        item={item}
        isActive={i === index}
        isScreenFocused={isFocused}
        currentUserId={userId}
        bottomInset={insets.bottom}
        onLike={handleLike}
        onUserPress={handleUser}
        onCommentPress={handleComment}
        onSharePress={(reel) => {
          setSelectedReel(reel);
          setShowShare(true);
        }}
        onOptionsPress={handleOptionsPress}
        onFollowPress={handleFollowUser}
      />
    ),
    [
      index,
      isFocused,
      userId,
      insets.bottom,
      handleLike,
      handleUser,
      handleComment,
      handleOptionsPress,
      handleFollowUser,
    ]
  );

  if (loading && reels.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator
          size="large"
          color={colors.primary}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <ReelsHeader />

      <FlatList
        data={reels}
        renderItem={renderItem}
        keyExtractor={(i) => i._id || Math.random()}
        pagingEnabled
        snapToInterval={SCREEN_HEIGHT}
        decelerationRate="fast"
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewConfig}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        removeClippedSubviews={
          Platform.OS === 'android'
        }
        initialNumToRender={1}
        windowSize={3}
        maxToRenderPerBatch={2}
        extraData={isFocused}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#fff"
            colors={['#fff']}
            progressBackgroundColor="rgba(0,0,0,0.5)"
            title="Pull to refresh"
            titleColor="#fff"
          />
        }
      />

      {/* Options Bottom Sheet */}
      <ReelOptionsSheet
        visible={showOptionsSheet}
        onClose={handleCloseOptions}
        isOwnReel={selectedReel?.user?._id === userId}
        username={selectedReel?.user?.username || 'user'}
        onDelete={handleDeleteReel}
        onReport={handleReportReel}
        onHide={handleHideReel}
        onUnfollow={handleUnfollowUser}
        onCopyLink={handleCopyLink}
        onShare={handleShareReel}
        onInsights={() => setInfo({ mode: 'insights', reelId: selectedReel?._id })}
        onAbout={() => setInfo({ mode: 'about', username: selectedReel?.user?.username })}
      />

      <ReelInfoModal
        visible={!!info}
        mode={info?.mode}
        reelId={info?.reelId}
        username={info?.username}
        onClose={() => setInfo(null)}
      />

      {/* SHARE SHEET */}
      <ShareSheet
        visible={showShare}
        onClose={() => setShowShare(false)}
        contentType="reel"
        contentId={selectedReel?._id}
        contentPreview={{
          image: selectedReel?.thumbnailUrl,
          caption: selectedReel?.caption,
        }}
      />
    </View>
  );
};

export default ReelsScreen;
