import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  Image,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import api from '@instachat/shared/src/services/api';
import { ROUTES } from '../../navigation/routes.constants';
import { avatarSource } from '../../utils/avatar';
import logger from '@instachat/shared/src/utils/logger';
import colors from '../../theme/colors';

const FollowingListScreen = ({ route, navigation }) => {
  const { userId } = route.params || {};
  const { user: authUser } = useSelector(state => state.auth);

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  // Pull-to-refresh re-runs the load effect.
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  };

  // ✅ Check if viewing own profile
  const isOwnProfile = userId === authUser?._id;

  useEffect(() => {
    if (!userId) return;

    const fetchFollowing = async () => {
      try {
        const res = await api.get(`/users/${userId}/following`);
        const list = res.data.data || [];

        if (isOwnProfile) {
          // ✅ Own profile: All users are followed by definition
          const formatted = list.map(u => ({
            ...u,
            isFollowing: true,
          }));
          setUsers(formatted);
        } else {
          // ✅ Other's profile: Check against our following list
          const myFollowingIds = authUser?.following?.map(f => f._id || f) || [];
          
          const formatted = list.map(u => ({
            ...u,
            isFollowing: myFollowingIds.includes(u._id),
          }));
          setUsers(formatted);
        }
      } catch (err) {
        logger.error('Following fetch error:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    };

    fetchFollowing();
  }, [userId, authUser, isOwnProfile, reloadKey]);

  const handleFollowToggle = async (targetUserId) => {
    const user = users.find(u => u._id === targetUserId);
    const wasFollowing = user?.isFollowing;

    // ✅ If viewing own following list and unfollowing, remove from list
    if (isOwnProfile && wasFollowing) {
      setUsers(prev => prev.filter(u => u._id !== targetUserId));
    } else {
      // ✅ Otherwise, just toggle the status
      setUsers(prev =>
        prev.map(u =>
          u._id === targetUserId
            ? { ...u, isFollowing: !u.isFollowing }
            : u
        )
      );
    }

    try {
      const res = await api.post(`/users/follow/${targetUserId}`);
      // Private accounts get a follow *request*; trust the server's answer.
      setUsers(prev =>
        prev.map(u =>
          u._id === targetUserId
            ? { ...u, isFollowing: !!res.data?.following, isRequested: !!res.data?.requested }
            : u
        )
      );
    } catch (err) {
      logger.error('Follow toggle error:', err);
      
      // Rollback on error
      if (isOwnProfile && wasFollowing) {
        // Re-add the removed user
        const restoredUser = { ...user, isFollowing: true };
        setUsers(prev => [...prev, restoredUser]);
      } else {
        // Revert the toggle
        setUsers(prev =>
          prev.map(u =>
            u._id === targetUserId
              ? { ...u, isFollowing: !u.isFollowing }
              : u
          )
        );
      }
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
        data={users}
        keyExtractor={item => item._id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <TouchableOpacity
              style={styles.left}
              onPress={() =>
                navigation.navigate(ROUTES.USER_PROFILE, {
                  username: item.username,
                })
              }
            >
              <Image
                source={avatarSource(item.profilePicture)}
                style={styles.avatar}
              />
              <Text style={styles.username}>{item.username}</Text>
            </TouchableOpacity>

            {/* ✅ Don't show button for own profile */}
            {item._id !== authUser?._id && (
              <TouchableOpacity
                style={[
                  styles.followBtn,
                  (item.isFollowing || item.isRequested) && styles.followingBtn,
                ]}
                onPress={() => handleFollowToggle(item._id)}
              >
                <Text style={styles.followText}>
                  {item.isFollowing ? 'Following' : item.isRequested ? 'Requested' : 'Follow'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        contentContainerStyle={users.length === 0 ? styles.emptyContainer : null}
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.emptyText}>No following yet</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

export default FollowingListScreen;

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: 'black' 
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: '#888',
    fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    justifyContent: 'space-between',
  },
  left: { 
    flexDirection: 'row', 
    alignItems: 'center' 
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    marginRight: 12,
  },
  username: { 
    color: 'white', 
    fontSize: 16 
  },
  followBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    height: 30,
    borderRadius: 6,
    justifyContent: 'center',
  },
  followingBtn: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  followText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '600',
  },
});