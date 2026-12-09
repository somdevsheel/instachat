const express = require('express');
const router = express.Router();
const adminController = require('../controllers/admin.controller');
const { adminProtect, superAdminOnly } = require('../middlewares/admin.middleware');

/**
 * ======================================================
 * ADMIN ROUTES
 * All routes require admin authentication
 * Mount at: /api/v1/admin
 * ======================================================
 */

// All admin routes require authentication
router.use(adminProtect);

/* =========================
   DASHBOARD
========================= */
router.get('/dashboard', adminController.getDashboardStats);
router.get('/analytics', require('../controllers/analytics.controller').productOverview);

/* =========================
   USER MANAGEMENT
========================= */
router.get('/users', adminController.getUsers);
router.get('/users/:userId', adminController.getUserDetail);
router.put('/users/:userId/ban', adminController.banUser);
router.put('/users/:userId/unban', adminController.unbanUser);
router.put('/users/:userId/suspend', adminController.suspendUser);
router.delete('/users/:userId', superAdminOnly, adminController.deleteUser);

/* =========================
   POST MANAGEMENT
========================= */
router.get('/posts', adminController.getPosts);
router.delete('/posts/:postId', adminController.deletePost);

/* =========================
   REEL MANAGEMENT
========================= */
router.get('/reels', adminController.getReels);
router.delete('/reels/:reelId', adminController.deleteReel);

/* =========================
   STORY MANAGEMENT
========================= */
router.get('/stories', adminController.getStories);
router.delete('/stories/:storyId', adminController.deleteStory);

/* =========================
   COMMENT MANAGEMENT
========================= */
router.get('/comments', adminController.getComments);
router.delete('/comments/:commentId', adminController.deleteComment);

/* =========================
   REPORT MANAGEMENT
========================= */
router.get('/reports', adminController.getReports);
router.get('/reports/:reportId', adminController.getReportDetail);
router.put('/reports/:reportId/action', adminController.takeReportAction);
router.put('/reports/:reportId/assign', adminController.assignReport);
router.get('/admins', adminController.getAdmins);

/* =========================
   BULK ACTIONS (same rules as the single-item endpoints)
========================= */
router.post('/bulk', adminController.bulkAction);

/* =========================
   AUDIT LOG (superadmin only)
========================= */
router.get('/audit-log', superAdminOnly, adminController.getAuditLog);

module.exports = router;
