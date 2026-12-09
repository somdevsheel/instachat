import React, { useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { useDispatch, useSelector } from 'react-redux';
import { loadUser } from '@instachat/shared/src/redux/slices/authSlice';

import AuthStack from './AuthStack';
import MainTab from './MainTab';
import { linking } from './linking';
import ReelDetailScreen from '../screens/reels/ReelDetailScreen';
import CommunityScreen from '../screens/community/CommunityScreen';
import CommunityFormScreen from '../screens/community/CommunityFormScreen';
import GroupDetailScreen from '../screens/community/GroupDetailScreen';
import EventDetailScreen from '../screens/community/EventDetailScreen';
import ListingDetailScreen from '../screens/community/ListingDetailScreen';
import { ROUTES } from './routes.constants';
import { navigationRef } from './navigationRef';
import { track } from '@instachat/shared/src/services/analytics';

/* =========================
   PROFILE SCREENS
========================= */
import EditProfileScreen from '../screens/profile/EditProfileScreen';
import ProfileSettingsScreen from '../screens/profile/ProfileSettingsScreen';
import AccountSettingsScreen from '../screens/profile/AccountSettingsScreen';
import PrivacySettingsScreen from '../screens/profile/PrivacySettingsScreen';
import NotificationSettingsScreen from '../screens/profile/NotificationSettingsScreen';
import InsightsScreen from '../screens/profile/InsightsScreen';
import SecuritySettingsScreen from '../screens/profile/SecuritySettingsScreen';
import ChangePasswordScreen from '../screens/profile/ChangePasswordScreen';
import UserProfileScreen from '../screens/profile/UserProfileScreen';
import FollowListScreen from '../screens/profile/FollowListScreen';
import FollowersListScreen from '../screens/profile/FollowersListScreen';
import FollowingListScreen from '../screens/profile/FollowingListScreen';
import ManageCloseFriendsScreen from '../screens/profile/ManageCloseFriendsScreen';
import FollowRequestsScreen from '../screens/profile/FollowRequestsScreen';

/* =========================
   CONTENT CREATION
========================= */
import CreatePostScreen from '../screens/post/CreatePostScreen';
import PostDetailScreen from '../screens/post/PostDetailScreen';
import UploadScreen from '../screens/reels/UploadScreen';
import CreateStoryScreen from '../screens/feed/CreateStoryScreen';
import SearchScreen from '../screens/feed/SearchScreen';

/* =========================
   STORY
========================= */
import StoryViewer from '../components/story/StoryViewer';

/* =========================
   MESSAGING
========================= */
import ChatListScreen from '../screens/messaging/ChatListScreen';
import ChatDetailScreen from '../screens/messaging/ChatDetailScreen';
import NewChatScreen from '../screens/messaging/NewChatScreen';
import GroupInfoScreen from '../screens/messaging/GroupInfoScreen';
import StoryArchiveScreen from '../screens/story/StoryArchiveScreen';

/* =========================
   COMMENTS
========================= */
import CommentsScreen from '../screens/comments/CommentsScreen';

/* =========================
   NOTIFICATIONS
========================= */
import NotificationScreen from '../screens/NotificationScreen';

const Stack = createStackNavigator();

export default function AppNavigator() {
  const dispatch = useDispatch();
  const { isAuthenticated, loading } = useSelector(
    (state) => state.auth
  );

  /* =========================
     LOAD USER ON APP START
  ========================= */
  useEffect(() => {
    dispatch(loadUser());
  }, [dispatch]);

  // While checking auth state
  if (loading) return null;

  return (
    <NavigationContainer
      ref={navigationRef}
      linking={linking}
      onReady={() => isAuthenticated && track('app_open')}
      onStateChange={() => {
        // Screen views for product analytics (route names, never params).
        const name = navigationRef.getCurrentRoute?.()?.name;
        if (isAuthenticated && name) track('screen_view', { screen: String(name).toLowerCase() });
      }}
    >
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animationEnabled: true,
        }}
      >
        {isAuthenticated ? (
          <>
            {/* ✅ MAIN LOGGED-IN ENTRY */}
            <Stack.Screen
              name={ROUTES.MAIN_TAB}
              component={MainTab}
            />

            {/* Notifications */}
            <Stack.Screen
              name={ROUTES.NOTIFICATIONS}
              component={NotificationScreen}
            />

            {/* Messaging */}
            <Stack.Screen
              name={ROUTES.CHAT_LIST}
              component={ChatListScreen}
            />
            <Stack.Screen
              name={ROUTES.CHAT_DETAIL}
              component={ChatDetailScreen}
            />
            <Stack.Screen
              name={ROUTES.NEW_CHAT}
              component={NewChatScreen}
            />
            <Stack.Screen
              name={ROUTES.GROUP_INFO}
              component={GroupInfoScreen}
            />
            <Stack.Screen
              name={ROUTES.STORY_ARCHIVE}
              component={StoryArchiveScreen}
            />

            {/* Content */}
            <Stack.Screen
              name={ROUTES.CREATE_POST}
              component={CreatePostScreen}
            />
            <Stack.Screen
              name={ROUTES.POST_DETAIL}
              component={PostDetailScreen}
            />
            <Stack.Screen
              name={ROUTES.REEL_DETAIL}
              component={ReelDetailScreen}
            />

            {/* Groups, events, marketplace */}
            <Stack.Screen name={ROUTES.COMMUNITY} component={CommunityScreen} />
            <Stack.Screen name={ROUTES.COMMUNITY_FORM} component={CommunityFormScreen} />
            <Stack.Screen name={ROUTES.GROUP_DETAIL} component={GroupDetailScreen} />
            <Stack.Screen name={ROUTES.EVENT_DETAIL} component={EventDetailScreen} />
            <Stack.Screen name={ROUTES.LISTING_DETAIL} component={ListingDetailScreen} />
            <Stack.Screen
              name={ROUTES.UPLOAD_REEL}
              component={UploadScreen}
            />
            <Stack.Screen
              name={ROUTES.CREATE_STORY}
              component={CreateStoryScreen}
            />
            {/* Search: opened from the Home header (Reels took its tab) */}
            <Stack.Screen
              name={ROUTES.SEARCH}
              component={SearchScreen}
            />

            {/* Comments */}
            <Stack.Screen
              name={ROUTES.COMMENTS}
              component={CommentsScreen}
              options={{ headerShown: true }}
            />

            {/* Story Viewer */}
            <Stack.Screen
              name="STORY_VIEWER"
              component={StoryViewer}
            />

            {/* Profile */}
            <Stack.Screen
              name={ROUTES.USER_PROFILE}
              component={UserProfileScreen}
            />
            <Stack.Screen
              name={ROUTES.EDIT_PROFILE}
              component={EditProfileScreen}
            />
            <Stack.Screen
              name={ROUTES.PROFILE_SETTINGS}
              component={ProfileSettingsScreen}
            />
            <Stack.Screen
              name={ROUTES.ACCOUNT_SETTINGS}
              component={AccountSettingsScreen}
            />
            <Stack.Screen
              name={ROUTES.PRIVACY_SETTINGS}
              component={PrivacySettingsScreen}
            />
            <Stack.Screen
              name={ROUTES.NOTIFICATION_SETTINGS}
              component={NotificationSettingsScreen}
            />
            <Stack.Screen name={ROUTES.INSIGHTS} component={InsightsScreen} />
            <Stack.Screen
              name={ROUTES.SECURITY_SETTINGS}
              component={SecuritySettingsScreen}
            />
            <Stack.Screen
              name={ROUTES.CHANGE_PASSWORD}
              component={ChangePasswordScreen}
            />

            {/* Follow lists */}
            <Stack.Screen
              name={ROUTES.FOLLOW_LIST}
              component={FollowListScreen}
            />
            <Stack.Screen
              name="FOLLOWERS_LIST"
              component={FollowersListScreen}
            />
            <Stack.Screen
              name="FOLLOWING_LIST"
              component={FollowingListScreen}
            />
            <Stack.Screen
              name={ROUTES.MANAGE_CLOSE_FRIENDS}
              component={ManageCloseFriendsScreen}
            />
            <Stack.Screen
              name={ROUTES.FOLLOW_REQUESTS}
              component={FollowRequestsScreen}
            />
          </>
        ) : (
          /* ❌ NOT AUTHENTICATED */
          <Stack.Screen
            name="AUTH"
            component={AuthStack}
          />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
