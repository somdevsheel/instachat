const express = require('express');
const router = express.Router();

const userController = require('../../controllers/user.controller');
const { protect } = require('../../middlewares/auth.middleware');
const { otpSendLimiter, exportLimiter } = require('../../middlewares/rateLimiter');
const upload = require('../../middlewares/upload.middleware');
const passwordRateLimiter = require('../../middlewares/passwordRateLimiter');

/* ==============================
   SEARCH (MUST BE FIRST)
============================== */

router.get('/mutual', protect, userController.getMutualFollowers);
router.get('/search', protect, userController.searchUsers);

/* ==============================
   SUGGESTIONS
============================== */

router.get('/suggestions', protect, userController.getSuggestedUsers);

/* ==============================
   CREATOR INSIGHTS (own account)
============================== */

router.get('/me/insights', protect, require('../../controllers/analytics.controller').myInsights);

/* ==============================
   PROFILE
============================== */

router.get('/profile/:username', protect, userController.getUserProfile);
router.get('/about/:username', protect, userController.getAccountAbout);

router.put(
  '/update',
  protect,
  upload.single('avatar'),
  userController.updateUserProfile
);

/* ==============================
   🔐 PASSWORD UPDATE
============================== */

router.patch(
  '/update-password',
  protect,
  passwordRateLimiter,
  userController.updatePassword
);

/* ==============================
   📋 ACCOUNT SETTINGS (NEW)
============================== */

router.get('/me/export', protect, exportLimiter, userController.exportMyData);
router.get('/account-info', protect, userController.getAccountInfo);
router.patch('/account-info', protect, userController.updateAccountInfo);
router.post(
  '/account-info/email/request-otp',
  protect,
  otpSendLimiter,
  userController.requestEmailChangeOtp
);
router.delete('/delete-account', protect, userController.deleteAccount);

/* ==============================
   🔒 PRIVACY SETTINGS (NEW)
============================== */

router.get('/privacy', protect, userController.getPrivacySettings);
router.patch('/privacy', protect, userController.updatePrivacySettings);

// Block / Unblock
router.post('/block/:id', protect, userController.blockUser);
router.get('/blocked', protect, userController.getBlockedUsers);

// Mute / Unmute
router.post('/mute/:id', protect, userController.muteUser);
router.get('/muted', protect, userController.getMutedUsers);

/* ==============================
   🛡️ SECURITY SETTINGS (NEW)
============================== */

router.get('/login-activity', protect, userController.getLoginActivity);
router.patch('/two-factor', protect, userController.toggleTwoFactor);

/* ==============================
   🔔 PUSH NOTIFICATIONS
============================== */

router.post('/push-token', protect, userController.registerPushToken);
router.delete('/push-token', protect, userController.removePushToken);

/* ==============================
   FOLLOW / UNFOLLOW
============================== */

router.post('/follow/:id', protect, userController.followUser);

/* ==============================
   FOLLOW REQUESTS (private accounts)
============================== */

router.get('/follow-requests', protect, userController.getFollowRequests);
router.post(
  '/follow-requests/:id/:action(accept|decline)',
  protect,
  userController.respondToFollowRequest
);

/* ==============================
   💜 CLOSE FRIENDS (must stay above the generic /:id/:type route below)
============================== */

router.get('/close-friends/manage', protect, userController.getCloseFriendsCandidates);
router.put('/close-friends/:id', protect, userController.toggleCloseFriend);

/* ==============================
   FOLLOWERS / FOLLOWING (LAST)
============================== */

router.get('/:id/:type', protect, userController.getFollowList);

module.exports = router;