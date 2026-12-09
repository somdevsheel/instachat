const User = require('../models/user.model');
const getPagination = require('../utils/pagination');
const Post = require('../models/Post');
const Reel = require('../models/Reel');
const Story = require('../models/Story');
const Comment = require('../models/Comment');
const Report = require('../models/report.model');
const Notification = require('../models/notification.model');
const Chat = require('../models/chat.model');
const Message = require('../models/message.model');
const catchAsync = require('../utils/catchAsync');
const escapeRegex = require('../utils/escapeRegex');
const graph = require('../services/graph.service');
const { deleteAccountData } = require('../services/accountDeletion.service');
const contentDeletion = require('../services/contentDeletion.service');
const audit = require('../services/adminAudit.service');
const AdminAction = require('../models/adminAction.model');
const logger = require('../utils/logger');
const mongoose = require('mongoose');
const { getIO } = require('../services/socket.service');
const moderation = require('../services/moderation.service');

/* =========================
   MODERATION GUARDS
========================= */
const ROLE_RANK = { user: 0, admin: 1, superadmin: 2 };

const httpError = (message, statusCode) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/**
 * Admins may only moderate accounts with a LOWER role than their own,
 * and never themselves — so one admin can't ban/delete another admin
 * or the superadmin, and nobody can lock themselves out by accident.
 */
const assertCanModerate = async (actor, targetId) => {
  if (!mongoose.isValidObjectId(targetId)) throw httpError('User not found', 404);
  if (String(targetId) === actor._id.toString()) {
    throw httpError("You can't moderate your own account", 400);
  }
  const target = await User.findById(targetId).select('role');
  if (!target) throw httpError('User not found', 404);
  if ((ROLE_RANK[target.role] || 0) >= (ROLE_RANK[actor.role] || 0)) {
    throw httpError("You can't moderate an account with equal or higher privileges", 403);
  }
  return target;
};

/**
 * Close a user's live socket connections (on every server process).
 * Bans etc. already block new requests; this stops an open session
 * from continuing to receive realtime events.
 */
const disconnectUser = (userId) => {
  try {
    getIO().in(String(userId)).disconnectSockets(true);
  } catch (err) {
    logger.error('Failed to disconnect user sockets:', err);
  }
};

/* ======================================================
   DASHBOARD STATS
   GET /api/v1/admin/dashboard
====================================================== */
exports.getDashboardStats = catchAsync(async (req, res) => {
  const [
    totalUsers,
    totalPosts,
    totalReels,
    totalStories,
    totalReports,
    pendingReports,
    bannedUsers,
    newUsersToday,
    newPostsToday,
    recentReports,
  ] = await Promise.all([
    User.countDocuments(),
    Post.countDocuments(),
    Reel.countDocuments(),
    Story.countDocuments({ expiresAt: { $gt: new Date() } }),
    Report.countDocuments(),
    Report.countDocuments({ status: 'pending' }),
    User.countDocuments({ isBanned: true }),
    User.countDocuments({
      createdAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) },
    }),
    Post.countDocuments({
      createdAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) },
    }),
    Report.find({ status: 'pending' })
      .populate('reporter', 'username profilePicture')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
  ]);

  // User growth (last 7 days)
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  const userGrowth = await User.aggregate([
    { $match: { createdAt: { $gte: sevenDaysAgo } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  // Content growth (last 7 days)
  const contentGrowth = await Post.aggregate([
    { $match: { createdAt: { $gte: sevenDaysAgo } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  res.status(200).json({
    success: true,
    data: {
      stats: {
        totalUsers,
        totalPosts,
        totalReels,
        totalStories,
        totalReports,
        pendingReports,
        bannedUsers,
        newUsersToday,
        newPostsToday,
      },
      userGrowth,
      contentGrowth,
      recentReports,
    },
  });
});

/* ======================================================
   USER MANAGEMENT
====================================================== */

// GET /api/v1/admin/users
exports.getUsers = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const search = req.query.search || '';
  const status = req.query.status; // active, banned, suspended
  const sortBy = req.query.sortBy || 'createdAt';
  const order = req.query.order === 'asc' ? 1 : -1;

  const filter = {};

  if (search) {
    filter.$or = [
      { username: { $regex: escapeRegex(search), $options: 'i' } },
      { name: { $regex: escapeRegex(search), $options: 'i' } },
      { email: { $regex: escapeRegex(search), $options: 'i' } },
    ];
  }

  if (status === 'banned') filter.isBanned = true;
  if (status === 'suspended') filter.isSuspended = true;
  if (status === 'active') {
    filter.isBanned = { $ne: true };
    filter.isSuspended = { $ne: true };
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .select('-password -passwordResetToken -loginActivity')
      .sort({ [sortBy]: order })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  // Add post/reel counts (+ follow counts from Postgres)
  const graphCounts = await graph.getCountsMany(users.map((u) => u._id.toString()));
  const enrichedUsers = await Promise.all(
    users.map(async ({ followers, following, closeFriends, blockedUsers, mutedUsers, ...user }) => {
      const [postCount, reelCount] = await Promise.all([
        Post.countDocuments({ user: user._id }),
        Reel.countDocuments({ user: user._id }),
      ]);
      return {
        ...user,
        postCount,
        reelCount,
        ...graphCounts[user._id.toString()],
      };
    })
  );

  res.status(200).json({
    success: true,
    data: enrichedUsers,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

// GET /api/v1/admin/users/:userId
exports.getUserDetail = catchAsync(async (req, res) => {
  const user = await User.findById(req.params.userId)
    .select('-password -passwordResetToken')
    .lean();

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const [posts, reels, reports, reportsMade, moderationHistory] = await Promise.all([
    Post.find({ user: user._id }).sort({ createdAt: -1 }).limit(20).lean(),
    Reel.find({ user: user._id }).sort({ createdAt: -1 }).limit(20).lean(),
    Report.find({ targetUser: user._id }).sort({ createdAt: -1 }).lean(),
    Report.find({ reporter: user._id }).sort({ createdAt: -1 }).lean(),
    AdminAction.find({ targetUser: user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .select('-ip')
      .lean(),
  ]);

  res.status(200).json({
    success: true,
    data: {
      ...user,
      posts,
      reels,
      reportsAgainst: reports,
      reportsMade,
      moderationHistory,
      ...(await graph.getCounts(user._id)),
    },
  });
});

// PUT /api/v1/admin/users/:userId/ban
exports.banUser = catchAsync(async (req, res) => {
  const { reason } = req.body;
  await assertCanModerate(req.user, req.params.userId);

  const user = await User.findByIdAndUpdate(
    req.params.userId,
    {
      isBanned: true,
      banReason: reason || 'Violated community guidelines',
    },
    { new: true }
  ).select('-password');

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  disconnectUser(user._id);
  const devicesBlocked = await moderation.blockDevicesOf(user._id, user.banReason);

  await audit.record(req, {
    action: 'user.ban',
    details: { devicesBlocked },
    targetType: 'user',
    targetId: user._id,
    targetUser: user._id,
    targetUsername: user.username,
    reason: user.banReason,
  });

  res.status(200).json({
    success: true,
    message: `User @${user.username} has been banned`,
    data: user,
  });
});

// PUT /api/v1/admin/users/:userId/unban
exports.unbanUser = catchAsync(async (req, res) => {
  await assertCanModerate(req.user, req.params.userId);
  const user = await User.findByIdAndUpdate(
    req.params.userId,
    {
      isBanned: false,
      isSuspended: false,
      suspendedUntil: null,
      banReason: '',
    },
    { new: true }
  ).select('-password');

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const devicesUnblocked = await moderation.unblockDevicesOf(user._id);

  await audit.record(req, {
    action: 'user.unban',
    details: { devicesUnblocked },
    targetType: 'user',
    targetId: user._id,
    targetUser: user._id,
    targetUsername: user.username,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
  });

  res.status(200).json({
    success: true,
    message: `User @${user.username} has been unbanned`,
    data: user,
  });
});

// PUT /api/v1/admin/users/:userId/suspend
exports.suspendUser = catchAsync(async (req, res) => {
  const { days, reason } = req.body;
  await assertCanModerate(req.user, req.params.userId);
  // 1..365 days (negative / huge values would make no sense)
  const suspendDays = Math.min(Math.max(parseInt(days, 10) || 7, 1), 365);

  const suspendedUntil = new Date();
  suspendedUntil.setDate(suspendedUntil.getDate() + suspendDays);

  const user = await User.findByIdAndUpdate(
    req.params.userId,
    {
      isSuspended: true,
      suspendedUntil,
      banReason: reason || `Suspended for ${suspendDays} days`,
    },
    { new: true }
  ).select('-password');

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  disconnectUser(user._id);

  await audit.record(req, {
    action: 'user.suspend',
    targetType: 'user',
    targetId: user._id,
    targetUser: user._id,
    targetUsername: user.username,
    reason: user.banReason,
    details: { days: suspendDays, suspendedUntil },
  });

  res.status(200).json({
    success: true,
    message: `User @${user.username} suspended for ${suspendDays} days`,
    data: user,
  });
});

// DELETE /api/v1/admin/users/:userId
exports.deleteUser = catchAsync(async (req, res) => {
  await assertCanModerate(req.user, req.params.userId);
  const user = await User.findById(req.params.userId).select('username email createdAt').lean();
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  // Full erasure: content, messages, media, likes, graph... (see service)
  await deleteAccountData(user._id);
  disconnectUser(user._id);

  await audit.record(req, {
    action: 'user.delete',
    targetType: 'user',
    targetId: user._id,
    targetUser: user._id,
    targetUsername: user.username,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
    details: audit.snapshotOf('user', user),
  });

  res.status(200).json({
    success: true,
    message: `User @${user.username} and all their content has been deleted`,
  });
});

/* ======================================================
   POST MANAGEMENT
====================================================== */

// GET /api/v1/admin/posts
exports.getPosts = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const search = req.query.search || '';
  const sortBy = req.query.sortBy || 'createdAt';
  const order = req.query.order === 'asc' ? 1 : -1;

  const filter = {};
  if (search) {
    filter.$or = [
      { caption: { $regex: escapeRegex(search), $options: 'i' } },
      { hashtags: { $regex: escapeRegex(search), $options: 'i' } },
    ];
  }

  const [posts, total] = await Promise.all([
    Post.find(filter)
      .populate('user', 'username name profilePicture')
      .sort({ [sortBy]: order })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Post.countDocuments(filter),
  ]);

  // Add report count for each post
  const enrichedPosts = await Promise.all(
    posts.map(async (post) => {
      const reportCount = await Report.countDocuments({
        targetPost: post._id,
        targetType: 'post',
      });
      return { ...post, reportCount };
    })
  );

  res.status(200).json({
    success: true,
    data: enrichedPosts,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

// DELETE /api/v1/admin/posts/:postId
exports.deletePost = catchAsync(async (req, res) => {
  const post = await Post.findById(req.params.postId);
  if (!post) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }

  // Media (S3 + variants), comments, reposts, saves, notifications
  await Promise.all([
    contentDeletion.deletePost(post._id),
    Report.updateMany(
      { targetPost: post._id },
      { status: 'resolved', actionTaken: 'content_removed' }
    ),
  ]);

  await audit.record(req, {
    action: 'post.delete',
    targetType: 'post',
    targetId: post._id,
    targetUser: post.user,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
    details: audit.snapshotOf('post', post),
  });

  res.status(200).json({
    success: true,
    message: 'Post deleted successfully',
  });
});

/* ======================================================
   REEL MANAGEMENT
====================================================== */

// GET /api/v1/admin/reels
exports.getReels = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const search = req.query.search || '';
  const sortBy = req.query.sortBy || 'createdAt';
  const order = req.query.order === 'asc' ? 1 : -1;

  const filter = {};
  if (search) {
    filter.caption = { $regex: escapeRegex(search), $options: 'i' };
  }

  const [reels, total] = await Promise.all([
    Reel.find(filter)
      .populate('user', 'username name profilePicture')
      .select('+videoKey')
      .sort({ [sortBy]: order })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Reel.countDocuments(filter),
  ]);

  const enrichedReels = await Promise.all(
    reels.map(async (reel) => {
      const reportCount = await Report.countDocuments({
        targetReel: reel._id,
        targetType: 'reel',
      });
      return { ...reel, reportCount };
    })
  );

  res.status(200).json({
    success: true,
    data: enrichedReels,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

// DELETE /api/v1/admin/reels/:reelId
exports.deleteReel = catchAsync(async (req, res) => {
  const reel = await Reel.findById(req.params.reelId).select('+videoKey');
  if (!reel) {
    return res.status(404).json({ success: false, message: 'Reel not found' });
  }

  await Promise.all([
    contentDeletion.deleteReel(reel._id),
    Report.updateMany(
      { targetReel: reel._id },
      { status: 'resolved', actionTaken: 'content_removed' }
    ),
  ]);

  await audit.record(req, {
    action: 'reel.delete',
    targetType: 'reel',
    targetId: reel._id,
    targetUser: reel.user,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
    details: audit.snapshotOf('reel', reel),
  });

  res.status(200).json({
    success: true,
    message: 'Reel deleted successfully',
  });
});

/* ======================================================
   STORY MANAGEMENT
====================================================== */

// GET /api/v1/admin/stories
exports.getStories = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const showExpired = req.query.showExpired === 'true';

  const filter = {};
  if (!showExpired) {
    filter.expiresAt = { $gt: new Date() };
  }

  const [stories, total] = await Promise.all([
    Story.find(filter)
      .populate('user', 'username name profilePicture')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Story.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: stories,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

// DELETE /api/v1/admin/stories/:storyId
exports.deleteStory = catchAsync(async (req, res) => {
  const story = await Story.findById(req.params.storyId);
  if (!story) {
    return res
      .status(404)
      .json({ success: false, message: 'Story not found' });
  }

  await Promise.all([
    contentDeletion.deleteStory(story._id),
    Report.updateMany(
      { targetStory: story._id },
      { status: 'resolved', actionTaken: 'content_removed' }
    ),
  ]);

  await audit.record(req, {
    action: 'story.delete',
    targetType: 'story',
    targetId: story._id,
    targetUser: story.user,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
    details: audit.snapshotOf('story', story),
  });

  res.status(200).json({
    success: true,
    message: 'Story deleted successfully',
  });
});

/* ======================================================
   REPORT MANAGEMENT
====================================================== */

// GET /api/v1/admin/reports
exports.getReports = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const status = req.query.status; // pending, reviewing, resolved, dismissed
  const targetType = req.query.targetType; // post, reel, story, comment, user
  const source = req.query.source; // user, auto

  const filter = {};
  // 'open' = the review queue: pending or being reviewed.
  if (status === 'open') filter.status = { $in: ['pending', 'reviewing'] };
  else if (typeof status === 'string' && status) filter.status = status;
  if (typeof targetType === 'string' && targetType) filter.targetType = targetType;
  if (source === 'user' || source === 'auto') filter.source = source;
  // Queue views: mine, unassigned, or one admin's.
  const assignee = req.query.assignee;
  if (assignee === 'me') filter.assignedTo = req.user._id;
  else if (assignee === 'unassigned') filter.assignedTo = null;
  else if (typeof assignee === 'string' && mongoose.isValidObjectId(assignee)) filter.assignedTo = assignee;

  const [reports, total] = await Promise.all([
    Report.find(filter)
      .populate('reporter', 'username profilePicture')
      .populate('targetUser', 'username profilePicture')
      .populate('targetPost', 'caption media')
      .populate('targetReel', 'caption videoUrl thumbnailUrl')
      .populate('targetStory', 'media')
      .populate('reviewedBy', 'username')
      .populate('assignedTo', 'username profilePicture')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Report.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: reports,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

// GET /api/v1/admin/reports/:reportId
exports.getReportDetail = catchAsync(async (req, res) => {
  const report = await Report.findById(req.params.reportId)
    .populate('reporter', 'username name profilePicture email')
    .populate('targetUser', 'username name profilePicture email')
    .populate({
      path: 'targetPost',
      populate: { path: 'user', select: 'username profilePicture' },
    })
    .populate({
      path: 'targetReel',
      populate: { path: 'user', select: 'username profilePicture' },
    })
    .populate({
      path: 'targetStory',
      populate: { path: 'user', select: 'username profilePicture' },
    })
    .populate('reviewedBy', 'username')
    .populate('assignedTo', 'username profilePicture')
    .lean();

  if (!report) {
    return res
      .status(404)
      .json({ success: false, message: 'Report not found' });
  }

  res.status(200).json({
    success: true,
    data: report,
  });
});

/**
 * PUT /api/v1/admin/reports/:reportId/assign
 * Body: { assignee: 'me' | <admin user id> | null }. Assigning an open
 * report marks it 'reviewing'; unassigning puts it back to 'pending'.
 */
exports.assignReport = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.reportId)) {
    return res.status(404).json({ success: false, message: 'Report not found' });
  }
  const report = await Report.findById(req.params.reportId);
  if (!report) {
    return res.status(404).json({ success: false, message: 'Report not found' });
  }
  if (!['pending', 'reviewing'].includes(report.status)) {
    return res.status(400).json({ success: false, message: 'This report is already closed' });
  }

  const { assignee } = req.body || {};
  let assigneeUser = null;
  if (assignee === 'me') {
    assigneeUser = req.user;
  } else if (assignee) {
    if (!mongoose.isValidObjectId(assignee)) {
      return res.status(400).json({ success: false, message: 'Invalid assignee' });
    }
    assigneeUser = await User.findById(assignee).select('username role');
    if (!assigneeUser || !['admin', 'superadmin'].includes(assigneeUser.role)) {
      return res.status(400).json({ success: false, message: 'Reports can only be assigned to admins' });
    }
  }

  report.assignedTo = assigneeUser ? assigneeUser._id : null;
  report.assignedAt = assigneeUser ? new Date() : null;
  report.status = assigneeUser ? 'reviewing' : 'pending';
  await report.save();
  await report.populate('assignedTo', 'username profilePicture');

  await audit.record(req, {
    action: 'report.assign',
    targetType: 'report',
    targetId: report._id,
    targetUser: report.targetUser || null,
    details: { assignedTo: assigneeUser ? String(assigneeUser._id) : null, assigneeUsername: assigneeUser?.username || null },
  });

  res.status(200).json({ success: true, data: report });
});

/** GET /api/v1/admin/admins: who reports can be assigned to. */
exports.getAdmins = catchAsync(async (req, res) => {
  const admins = await User.find({ role: { $in: ['admin', 'superadmin'] } })
    .select('username name profilePicture role')
    .sort({ username: 1 })
    .limit(200)
    .lean();
  res.status(200).json({ success: true, data: admins });
});

// PUT /api/v1/admin/reports/:reportId/action
exports.takeReportAction = catchAsync(async (req, res) => {
  const { action, adminNotes } = req.body;
  // action: dismiss, remove_content, warn_user, suspend_user, ban_user

  const report = await Report.findById(req.params.reportId);
  if (!report) {
    return res
      .status(404)
      .json({ success: false, message: 'Report not found' });
  }

  // Strikes count once per report, when it is first acted on.
  const wasOpen = ['pending', 'reviewing'].includes(report.status);

  report.reviewedBy = req.user._id;
  report.reviewedAt = new Date();
  report.adminNotes = adminNotes || '';

  // For the audit log: what was removed, captured before it's gone.
  let contentSnapshot = null;

  switch (action) {
    case 'dismiss':
      report.status = 'dismissed';
      report.actionTaken = 'dismissed';
      break;

    case 'remove_content':
      report.status = 'resolved';
      report.actionTaken = 'content_removed';

      // Delete the content
      if (report.targetType === 'post' && report.targetPost) {
        contentSnapshot = audit.snapshotOf('post', await Post.findById(report.targetPost).lean());
        await contentDeletion.deletePost(report.targetPost);
      } else if (report.targetType === 'reel' && report.targetReel) {
        contentSnapshot = audit.snapshotOf(
          'reel',
          await Reel.findById(report.targetReel).select('+videoKey').lean()
        );
        await contentDeletion.deleteReel(report.targetReel);
      } else if (report.targetType === 'story' && report.targetStory) {
        contentSnapshot = audit.snapshotOf('story', await Story.findById(report.targetStory).lean());
        await contentDeletion.deleteStory(report.targetStory);
      } else if (report.targetType === 'comment' && report.targetComment) {
        contentSnapshot = audit.snapshotOf('comment', await Comment.findById(report.targetComment).lean());
        await Comment.deleteOne({ _id: report.targetComment });
      }
      break;

    case 'warn_user':
      report.status = 'resolved';
      report.actionTaken = 'user_warned';
      // Could send a notification to the user
      if (report.targetUser) {
        await Notification.create({
          recipient: report.targetUser,
          sender: req.user._id,
          type: 'mention',
          message: 'Your content was flagged for violating community guidelines. Please review our policies.',
        });
      }
      break;

    case 'suspend_user':
      if (report.targetUser) await assertCanModerate(req.user, report.targetUser);
      report.status = 'resolved';
      report.actionTaken = 'user_suspended';
      if (report.targetUser) {
        const suspendUntil = new Date();
        suspendUntil.setDate(suspendUntil.getDate() + 7);
        await User.findByIdAndUpdate(report.targetUser, {
          isSuspended: true,
          suspendedUntil: suspendUntil,
          banReason: 'Suspended due to reported content',
        });
        // After the update, so an instant reconnect is already refused.
        disconnectUser(report.targetUser);
      }
      break;

    case 'ban_user':
      if (report.targetUser) await assertCanModerate(req.user, report.targetUser);
      report.status = 'resolved';
      report.actionTaken = 'user_banned';
      if (report.targetUser) {
        await moderation.banAccount(report.targetUser, 'Banned due to reported content');
        disconnectUser(report.targetUser);
      }
      break;

    default:
      return res.status(400).json({
        success: false,
        message: 'Invalid action',
      });
  }

  await report.save();

  // A confirmed violation: one strike, and an automatic ban (with its
  // devices blocked) at MODERATION_STRIKE_LIMIT.
  let strike = null;
  if (wasOpen && report.targetUser && ['remove_content', 'warn_user', 'suspend_user'].includes(action)) {
    strike = await moderation.addStrike(report.targetUser, `Report ${report._id}: ${report.reason}`);
    if (strike.banned) disconnectUser(report.targetUser);
  }

  await audit.record(req, {
    action: `report.${action}`,
    targetType: 'report',
    targetId: report._id,
    targetUser: report.targetUser || null,
    reason: report.adminNotes,
    details: {
      reportReason: report.reason,
      reportedType: report.targetType,
      ...(contentSnapshot ? { content: contentSnapshot } : {}),
      ...(strike ? { strikes: strike.strikes, autoBanned: strike.banned } : {}),
    },
  });

  res.status(200).json({
    success: true,
    message: `Report ${action} successfully`,
    data: report,
    ...(strike ? { strikes: strike.strikes, autoBanned: strike.banned } : {}),
  });
});

/* ======================================================
   COMMENT MANAGEMENT
====================================================== */

// GET /api/v1/admin/comments
exports.getComments = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const search = req.query.search || '';

  const filter = {};
  if (search) {
    filter.content = { $regex: escapeRegex(search), $options: 'i' };
  }

  const [comments, total] = await Promise.all([
    Comment.find(filter)
      .populate('user', 'username profilePicture')
      .populate('post', 'caption')
      .populate('reel', 'caption')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Comment.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: comments,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

// DELETE /api/v1/admin/comments/:commentId
exports.deleteComment = catchAsync(async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment) {
    return res
      .status(404)
      .json({ success: false, message: 'Comment not found' });
  }

  // Decrement comment count on parent
  if (comment.post) {
    await Post.findByIdAndUpdate(comment.post, {
      $inc: { commentsCount: -1 },
    });
  }
  if (comment.reel) {
    await Reel.findByIdAndUpdate(comment.reel, {
      $inc: { commentsCount: -1 },
    });
  }

  await Comment.deleteOne({ _id: comment._id });

  await audit.record(req, {
    action: 'comment.delete',
    targetType: 'comment',
    targetId: comment._id,
    targetUser: comment.user,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
    details: audit.snapshotOf('comment', comment),
  });

  res.status(200).json({
    success: true,
    message: 'Comment deleted successfully',
  });
});

/* ======================================================
   REPORT CREATION (For regular users - add to user routes)
   POST /api/v1/reports
====================================================== */
exports.createReport = catchAsync(async (req, res) => {
  const { targetType, targetId, reason, description } = req.body;

  if (!targetType || !targetId || !reason) {
    return res.status(400).json({
      success: false,
      message: 'targetType, targetId, and reason are required',
    });
  }

  if (!mongoose.isValidObjectId(targetId)) {
    return res.status(404).json({ success: false, message: 'Reported content not found' });
  }

  const reportData = {
    reporter: req.user.id,
    targetType,
    reason,
    description: description || '',
  };

  // Set the correct target reference
  switch (targetType) {
    case 'post':
      reportData.targetPost = targetId;
      const post = await Post.findById(targetId);
      if (post) reportData.targetUser = post.user;
      break;
    case 'reel':
      reportData.targetReel = targetId;
      const reel = await Reel.findById(targetId);
      if (reel) reportData.targetUser = reel.user;
      break;
    case 'story':
      reportData.targetStory = targetId;
      const story = await Story.findById(targetId);
      if (story) reportData.targetUser = story.user;
      break;
    case 'comment':
      reportData.targetComment = targetId;
      const comment = await Comment.findById(targetId);
      if (comment) reportData.targetUser = comment.user;
      break;
    case 'user':
      reportData.targetUser = targetId;
      break;
    default:
      return res.status(400).json({
        success: false,
        message: 'Invalid target type',
      });
  }

  const targetField = {
    post: 'targetPost',
    reel: 'targetReel',
    story: 'targetStory',
    comment: 'targetComment',
    user: 'targetUser',
  }[targetType];

  // Reporting something that doesn't exist.
  if (targetType !== 'user' && !reportData.targetUser) {
    return res.status(404).json({ success: false, message: 'Reported content not found' });
  }
  if (targetType === 'user' && !(await User.exists({ _id: targetId }))) {
    return res.status(404).json({ success: false, message: 'Reported user not found' });
  }

  // One open report per reporter per target (no report spamming).
  const existing = await Report.findOne({
    reporter: req.user.id,
    [targetField]: targetId,
    status: { $in: ['pending', 'reviewing'] },
  });
  if (existing) {
    return res.status(200).json({
      success: true,
      message: 'You have already reported this',
      data: existing,
    });
  }

  const report = await Report.create(reportData);

  res.status(201).json({
    success: true,
    message: 'Report submitted successfully',
    data: report,
  });
});

/* ======================================================
   AUDIT LOG (SUPERADMIN)
====================================================== */

// GET /api/v1/admin/audit-log?actor=&targetUser=&action=&before=
exports.getAuditLog = catchAsync(async (req, res) => {
  const { page, limit } = getPagination(req.query, { defaultLimit: 50, maxLimit: 100 });

  const filter = {};
  const isId = (v) => typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);
  if (isId(req.query.actor)) filter.actor = req.query.actor;
  if (isId(req.query.targetUser)) filter.targetUser = req.query.targetUser;
  if (typeof req.query.action === 'string' && AdminAction.ACTIONS.includes(req.query.action)) {
    filter.action = req.query.action;
  }

  const [entries, total] = await Promise.all([
    AdminAction.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AdminAction.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: entries,
    actions: AdminAction.ACTIONS,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

/* ======================================================
   BULK ACTIONS
   POST /api/v1/admin/bulk
   Body: { type, action, ids: [...] (≤ 100), reason?, adminNotes?, days? }

   Each item goes through the same handler as the single-item endpoint,
   so role guards, content cleanup, strikes and the audit log are
   exactly the same. Items are processed one by one; one failure doesn't
   stop the rest. Returns per-item results.
====================================================== */
const MAX_BULK = 100;

/** Runs an Express handler in-process and captures its response. */
const runHandler = (handler, req, { params, body }) =>
  new Promise((resolve) => {
    const subReq = Object.create(req);
    subReq.params = params;
    subReq.body = body;
    const result = { status: 200, body: null };
    const subRes = {
      status(code) {
        result.status = code;
        return subRes;
      },
      json(payload) {
        result.body = payload;
        resolve(result);
        return subRes;
      },
      set() {
        return subRes;
      },
    };
    const next = (err) => {
      resolve({
        status: err?.statusCode || 500,
        body: { success: false, message: err?.statusCode ? err.message : 'Failed' },
      });
    };
    Promise.resolve(handler(subReq, subRes, next)).catch(next);
  });

const BULK = {
  reports: {
    param: 'reportId',
    actions: {
      dismiss: (b) => [exports.takeReportAction, { action: 'dismiss', adminNotes: b.adminNotes }],
      remove_content: (b) => [exports.takeReportAction, { action: 'remove_content', adminNotes: b.adminNotes }],
      warn_user: (b) => [exports.takeReportAction, { action: 'warn_user', adminNotes: b.adminNotes }],
      assign_me: () => [exports.assignReport, { assignee: 'me' }],
      unassign: () => [exports.assignReport, { assignee: null }],
    },
  },
  posts: { param: 'postId', actions: { delete: (b) => [exports.deletePost, { reason: b.reason }] } },
  reels: { param: 'reelId', actions: { delete: (b) => [exports.deleteReel, { reason: b.reason }] } },
  stories: { param: 'storyId', actions: { delete: (b) => [exports.deleteStory, { reason: b.reason }] } },
  comments: { param: 'commentId', actions: { delete: (b) => [exports.deleteComment, { reason: b.reason }] } },
  users: {
    param: 'userId',
    actions: {
      ban: (b) => [exports.banUser, { reason: b.reason }],
      unban: (b) => [exports.unbanUser, { reason: b.reason }],
      suspend: (b) => [exports.suspendUser, { days: b.days, reason: b.reason }],
    },
  },
};

exports.bulkAction = catchAsync(async (req, res) => {
  const { type, action, ids } = req.body || {};
  const spec = BULK[type];
  const make = spec?.actions[action];
  if (!make) {
    return res.status(400).json({ success: false, message: 'Unknown bulk type or action' });
  }
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'ids must be a non-empty array' });
  }
  if (ids.length > MAX_BULK) {
    return res.status(400).json({ success: false, message: `At most ${MAX_BULK} items at a time` });
  }

  const unique = [...new Set(ids.map(String))];
  const results = [];
  for (const id of unique) {
    if (!mongoose.isValidObjectId(id)) {
      results.push({ id, ok: false, status: 400, message: 'Invalid id' });
      continue;
    }
    const [handler, body] = make(req.body);
    const out = await runHandler(handler, req, { params: { [spec.param]: id }, body });
    results.push({
      id,
      ok: out.status < 400,
      status: out.status,
      ...(out.status >= 400 ? { message: out.body?.message || 'Failed' } : {}),
    });
  }

  const succeeded = results.filter((r) => r.ok).length;
  res.status(200).json({
    success: true,
    data: { succeeded, failed: results.length - succeeded, results },
  });
});
