import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import api from '@instachat/shared/src/services/api';
import { ROUTES } from '../../navigation/routes.constants';
import { avatarSource } from '../../utils/avatar';
import logger from '@instachat/shared/src/utils/logger';
import colors from '../../theme/colors';

const FollowListScreen = ({ route, navigation }) => {
  const { userId, type } = route.params; // type = followers | following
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

  useEffect(() => {
    const fetchList = async () => {
      try {
        // ✅ FIXED: Correct order is /:id/:type
        const res = await api.get(`/users/${userId}/${type}`);
        setUsers(res.data.data);
      } catch (e) {
        logger.error('Fetch list error:', e);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    };

    fetchList();
  }, [userId, type, reloadKey]);

  // ✅ Handle follow/unfollow
  const handleFollowToggle = async (targetUserId) => {
    // Optimistically update UI
    setUsers(prev =>
      prev.map(u =>
        u._id === targetUserId
          ? { ...u, isFollowing: !u.isFollowing }
          : u
      )
    );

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
      setUsers(prev =>
        prev.map(u =>
          u._id === targetUserId
            ? { ...u, isFollowing: !u.isFollowing }
            : u
        )
      );
    }
  };

  const renderItem = ({ item }) => {
    return (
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

        {authUser._id !== item._id && (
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
    );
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
        renderItem={renderItem}
        contentContainerStyle={users.length === 0 ? styles.emptyContainer : null}
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.emptyText}>
              No {type} yet
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

export default FollowListScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'black',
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
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 12,
  },
  username: {
    color: 'white',
    fontSize: 16,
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
  },
  followText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '600',
  },
});