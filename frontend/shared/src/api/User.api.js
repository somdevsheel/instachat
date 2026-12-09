// /* ==============================
//    📋 ACCOUNT SETTINGS (NEW)
// ============================== */

// /* ==============================
//    🔒 PRIVACY SETTINGS (NEW)
// ============================== */

// /* ==============================
//    🛡️ SECURITY SETTINGS (NEW)
// ============================== */

import api from '../services/api';
import logger from '../utils/logger';

/* ==============================
   SEARCH
============================== */

export const searchUsers = async (query) => {
  const res = await api.get(`/users/search?q=${query}`);
  return res.data;
};

export const getMutualFollowers = async () => {
  const res = await api.get('/users/mutual');
  return res.data;
};

/* ==============================
   PROFILE
============================== */

export const getUserProfile = async (username) => {
  const res = await api.get(`/users/profile/${username}`);
  return res.data;
};

export const getMyProfile = async () => {
  const res = await api.get('/auth/me');
  return res.data;
};

export const updateUserProfile = async (formData) => {
  const res = await api.put('/users/update', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return res.data;
};

/* ==============================
   FOLLOW
============================== */

export const followUser = async (userId) => {
  const res = await api.post(`/users/follow/${userId}`, null, { holdWhenOffline: true });
  return res.data;
};

export const getSuggestedUsers = async () => {
  const res = await api.get('/users/suggestions');
  return res.data;
};

export const toggleFollowUser = async (userId) => {
  const res = await api.post(`/users/follow/${userId}`, null, { holdWhenOffline: true });
  return res.data;
};

export const getFollowList = async (userId, type) => {
  const res = await api.get(`/users/${userId}/${type}`);
  return res.data;
};

/* ==============================
   💜 CLOSE FRIENDS
============================== */

export const getCloseFriendsCandidates = async () => {
  const res = await api.get('/users/close-friends/manage');
  return res.data;
};

export const toggleCloseFriend = async (userId) => {
  const res = await api.put(`/users/close-friends/${userId}`);
  return res.data;
};

/* ==============================
   📋 ACCOUNT SETTINGS
============================== */

export const getAccountInfo = async () => {
  const res = await api.get('/users/account-info');
  return res.data;
};

export const updateAccountInfo = async (data) => {
  const res = await api.patch('/users/account-info', data);
  return res.data;
};

// Full copy of my data ("Download your data").
export const exportMyData = async () => {
  const res = await api.get('/users/me/export', { timeout: 60000 });
  return res.data;
};

// Pending follow requests to my (private) account.
export const getFollowRequests = async () => {
  const res = await api.get('/users/follow-requests');
  return res.data;
};

// action: 'accept' | 'decline'
export const respondToFollowRequest = async (userId, action) => {
  const res = await api.post(`/users/follow-requests/${userId}/${action}`);
  return res.data;
};

// Step 1 of an email change: sends a code to the NEW address. Step 2 is
// updateAccountInfo({ email, emailOtp }).
export const requestEmailChangeOtp = async (email) => {
  const res = await api.post('/users/account-info/email/request-otp', { email });
  return res.data;
};

export const deleteAccount = async (password) => {
  const res = await api.delete('/users/delete-account', {
    data: { password },
  });
  return res.data;
};

/* ==============================
   🔒 PRIVACY SETTINGS
============================== */

export const getPrivacySettings = async () => {
  const res = await api.get('/users/privacy');
  return res.data;
};

export const updatePrivacySettings = async (data) => {
  const res = await api.patch('/users/privacy', data);
  return res.data;
};

export const blockUser = async (userId) => {
  const res = await api.post(`/users/block/${userId}`);
  return res.data;
};

export const getBlockedUsers = async () => {
  const res = await api.get('/users/blocked');
  return res.data;
};

export const muteUser = async (userId) => {
  const res = await api.post(`/users/mute/${userId}`);
  return res.data;
};

export const getMutedUsers = async () => {
  const res = await api.get('/users/muted');
  return res.data;
};

/* ==============================
   🛡️ SECURITY SETTINGS
============================== */

export const getLoginActivity = async () => {
  const res = await api.get('/users/login-activity');
  return res.data;
};

export const updatePassword = async (currentPassword, newPassword) => {
  const res = await api.patch('/users/update-password', {
    currentPassword,
    newPassword,
  });
  return res.data;
};

export const toggleTwoFactor = async () => {
  try {
    const res = await api.patch('/users/two-factor');
    const data = res.data;

    // ✅ Log raw response so you can verify the shape during development
    logger.debug('[toggleTwoFactor] raw response:', JSON.stringify(data));

    const twoFactorEnabled =
      typeof data.twoFactorEnabled === 'boolean'
        ? data.twoFactorEnabled
        : typeof data.data?.twoFactorEnabled === 'boolean'
        ? data.data.twoFactorEnabled
        : typeof data.user?.twoFactorEnabled === 'boolean'
        ? data.user.twoFactorEnabled
        : null;

    if (twoFactorEnabled === null) {
      // Backend responded but we couldn't find the field — log and throw
      logger.warn(
        '[toggleTwoFactor] Could not find twoFactorEnabled in response:',
        JSON.stringify(data)
      );
      throw new Error('Unexpected response format from server');
    }

    return {
      success: data.success ?? true,
      twoFactorEnabled,
      message:
        data.message ??
        (twoFactorEnabled
          ? 'Two-factor authentication enabled'
          : 'Two-factor authentication disabled'),
    };
  } catch (err) {
    // ✅ Detailed error logging so you can see exactly what went wrong
    logger.error('[toggleTwoFactor] status :', err?.response?.status);
    logger.error('[toggleTwoFactor] data   :', JSON.stringify(err?.response?.data));
    logger.error('[toggleTwoFactor] message:', err?.message);
    throw err; // re-throw so SecuritySettingsScreen catch block handles it
  }
};

/* ==============================
   PUSH NOTIFICATIONS
============================== */

export const registerPushToken = async (token) => {
  const res = await api.post('/users/push-token', { token });
  return res.data;
};

export const removePushToken = async (token) => {
  const res = await api.delete('/users/push-token', { data: { token } });
  return res.data;
};
/** "About this account": { username, name, profilePicture, joinedAt, isPrivate } */
export const getAccountAbout = async (username) => {
  const res = await api.get(`/users/about/${encodeURIComponent(username)}`);
  return res.data;
};

/**
 * Creator insights for your own account (GET /users/me/insights).
 * days: 7, 30 or 90. Returns { totals, previous, series, topContent, … }.
 */
export const getMyInsights = async (days = 7) => {
  const res = await api.get('/users/me/insights', { params: { days } });
  return res.data;
};
