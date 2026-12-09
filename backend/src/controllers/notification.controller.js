const notificationService = require('../services/notification.service');
const getPagination = require('../utils/pagination');
const catchAsync = require('../utils/catchAsync');
const logger = require('../utils/logger');
const mongoose = require('mongoose');
const prefs = require('../services/notificationPrefs');

/**
 * Get user notifications
 */
exports.getNotifications = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 50 });

  const notifications = await notificationService.getUserNotifications(userId, page, limit, {
    grouped: req.query.grouped !== 'false',
  });

  res.status(200).json({
    success: true,
    results: notifications.length,
    data: notifications,
  });
});

/**
 * Get unread count
 */
exports.getUnreadCount = catchAsync(async (req, res) => {
  logger.debug('📢 getUnreadCount called for user:', req.user.id); // ✅ Debug log
  const userId = req.user.id;
  const count = await notificationService.getUnreadCount(userId);

  logger.debug('📢 Unread count:', count); // ✅ Debug log

  res.status(200).json({
    success: true,
    data: { count },
  });
});

/**
 * Mark notification as read
 */
exports.markAsRead = catchAsync(async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user.id;

  const notification = await notificationService.markAsRead(
    notificationId,
    userId
  );

  if (!notification) {
    return res.status(404).json({
      success: false,
      message: 'Notification not found',
    });
  }

  res.status(200).json({
    success: true,
    data: notification,
  });
});

/**
 * Mark all notifications as read
 */
exports.markAllAsRead = catchAsync(async (req, res) => {
  const userId = req.user.id;

  await notificationService.markAllAsRead(userId);

  res.status(200).json({
    success: true,
    message: 'All notifications marked as read',
  });
});

/**
 * Delete notification
 */
exports.deleteNotification = catchAsync(async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user.id;

  const notification = await notificationService.deleteNotification(
    notificationId,
    userId
  );

  if (!notification) {
    return res.status(404).json({
      success: false,
      message: 'Notification not found',
    });
  }

  res.status(200).json({
    success: true,
    message: 'Notification deleted',
  });
});

/**
 * Mark several notifications read: { ids: [...] } (a grouped item)
 */
exports.markManyAsRead = catchAsync(async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every((id) => mongoose.isValidObjectId(id))) {
    return res.status(400).json({ success: false, message: 'ids must be a list of notification ids' });
  }
  const updated = await notificationService.markManyAsRead(ids, req.user.id);
  res.status(200).json({ success: true, data: { updated } });
});

/**
 * Notification settings: { likes: { inApp, push }, comments, follows,
 * mentions, reposts, messages }
 */
exports.getSettings = catchAsync(async (req, res) => {
  res.status(200).json({ success: true, data: await prefs.getPrefs(req.user.id) });
});

exports.updateSettings = catchAsync(async (req, res) => {
  const result = await prefs.updatePrefs(req.user.id, req.body);
  if (result.error) return res.status(400).json({ success: false, message: result.error });
  res.status(200).json({ success: true, data: result.prefs });
});
