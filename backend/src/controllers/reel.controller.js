const analytics = require('../services/analytics.service');
const { filterText } = require('../utils/wordFilter');
const crypto = require('crypto');
const getPagination = require('../utils/pagination');
const { encodeCursor, decodeCursor, olderThan, parseLimit } = require('../utils/cursor');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const s3Client = require('../config/s3Client');
const catchAsync = require('../utils/catchAsync');

const Reel = require('../models/Reel');
const Comment = require('../models/Comment');
const Save = require('../models/save.model');
const Message = require('../models/message.model');
const MediaTranscode = require('../models/mediaTranscode.model');
const User = require('../models/user.model'); // ⭐ Use User model instead
const reelService = require('../services/reel.service');
const graph = require('../services/graph.service');
const access = require('../services/access.service');
const engagement = require('../services/engagement.service');
const ranking = require('../services/ranking.service');
const contentDeletion = require('../services/contentDeletion.service');
const mongoose = require('mongoose');
const notificationService = require('../services/notification.service');
const { verifyUploadedMedia } = require('../utils/verifyUpload');
const logger = require('../utils/logger');
const redis = require('../config/redis');

// One counted view per user per reel per window (rewatches and repeated
// API calls don't inflate the count).
const VIEW_WINDOW_SECONDS = 6 * 60 * 60;

/**
 * true if this view should be counted. Fails open: if Redis is down the
 * view counts, same policy as other Redis use (availability first).
 */
const claimView = async (reelId, userId) => {
  try {
    const ok = await redis.set(`reel_view:${reelId}:${userId}`, '1', 'EX', VIEW_WINDOW_SECONDS, 'NX');
    return ok === 'OK';
  } catch {
    return true;
  }
};

const CDN_BASE_URL =
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

/**
 * ======================================================
 * GET PRESIGNED URL FOR REEL UPLOAD
 * POST /api/v1/reels/presign
 * ======================================================
 */
exports.getPresignedUrl = catchAsync(async (req, res) => {
  const { mimeType, fileSizeMB } = req.body;
  const userId = req.user.id;

  logger.debug('🎬 Reel presign request:', { mimeType, fileSizeMB, userId });

  if (!mimeType) {
    return res.status(400).json({
      success: false,
      message: 'mimeType is required',
    });
  }

  const allowedMimeTypes = ['video/mp4', 'video/quicktime', 'video/x-matroska'];
  if (!allowedMimeTypes.includes(mimeType)) {
    return res.status(400).json({
      success: false,
      message: 'Only MP4, MOV, and MKV videos are allowed',
    });
  }

  const MAX_REEL_MB = 100;
  if (typeof fileSizeMB === 'number' && fileSizeMB > MAX_REEL_MB) {
    return res.status(400).json({
      success: false,
      message: `Reel video must be under ${MAX_REEL_MB}MB`,
    });
  }

  const timestamp = Date.now();
  // Unguessable: media URLs are public on the CDN, so the file name is
  // what protects e.g. a private account's photo from being found.
  const randomId = crypto.randomBytes(16).toString('hex');
  const extension = mimeType.split('/')[1] || 'mp4';
  const key = `users/${userId}/reels/${timestamp}-${randomId}.${extension}`;

  logger.debug('🔑 Generated S3 key:', key);

  const command = new PutObjectCommand({
    Bucket: process.env.AWS_BUCKET_NAME,
    Key: key,
    ContentType: mimeType,
    CacheControl: 'public, max-age=86400',
  });

  const uploadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: 900,
  });

  logger.debug('✅ Presigned URL generated for reel');

  res.status(200).json({
    success: true,
    data: {
      uploadUrl,
      key,
      expiresIn: 900,
    },
  });
});

/**
 * ======================================================
 * CREATE REEL (AFTER PRESIGNED UPLOAD)
 * POST /api/v1/reels
 * ======================================================
 */
exports.createReel = catchAsync(async (req, res) => {
  const { videoKey, caption, duration, thumbnailUrl } = req.body;
  const userId = req.user.id;

  logger.debug('🎬 Creating reel:', { videoKey, caption, userId });

  if (!videoKey) {
    return res.status(400).json({
      success: false,
      message: 'videoKey is required',
    });
  }

  await verifyUploadedMedia(videoKey, userId, 'video');

  const videoUrl = `${CDN_BASE_URL}/${videoKey}`;
  // Transcoding starts on upload, so the HLS stream may already be done.
  const transcode = await MediaTranscode.findOne({ videoKey, status: 'ready' }).select('hlsUrl').lean();

  logger.debug('🎬 Video URL:', videoUrl);
  logger.debug('🎬 CDN_BASE_URL:', CDN_BASE_URL);

  const reel = await Reel.create({
    user: userId,
    videoKey,
    videoUrl,
    ...(transcode?.hlsUrl ? { hlsUrl: transcode.hlsUrl } : {}),
    caption: caption || '',
    duration: duration || 0,
    // Only our own CDN, under the uploader's folder. An arbitrary URL
    // here would be loaded by every viewer (a tracking pixel leaking
    // their IP / device to a third-party server).
    thumbnailUrl:
      typeof thumbnailUrl === 'string' &&
      thumbnailUrl.startsWith(`${CDN_BASE_URL}/users/${userId}/`) &&
      !thumbnailUrl.includes('..')
        ? thumbnailUrl
        : '',
  });

  await reel.populate('user', 'username profilePicture');
  analytics.track('reel_created', userId);

  logger.debug('✅ Reel created:', {
    id: reel._id,
    videoUrl: reel.videoUrl,
    user: reel.user?.username,
  });

  // Private accounts' reels aren't broadcast to everyone.
  if (!req.user.isPrivate) {
    const io = req.app.get('io');
    if (io) io.emit('new_reel', reel);
  }

  res.status(201).json({
    success: true,
    data: reel,
  });
});

/**
 * ======================================================
 * GET REELS FEED - ⭐ UPDATED WITH isFollowing (User-based)
 * GET /api/v1/reels/feed
 * ======================================================
 */
exports.getReels = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10, maxLimit: 30 });

  // Paging: `before` (cursor from the previous page) is the current way.
  // App versions already installed send ?page=N instead; that path is kept,
  // including its `pagination` block, until those versions are gone.
  const cursor = decodeCursor(req.query.before);
  const legacyPaging = !cursor && req.query.page !== undefined;

  // Blocked, private-not-followed and muted authors stay out of the feed.
  const hidden = await access.getFeedExcludedAuthorIds(userId);
  const baseFilter = {
    isActive: { $ne: false },
    ...(hidden.length ? { user: { $nin: hidden } } : {}),
  };
  const filter = cursor ? { $and: [baseFilter, olderThan(cursor)] } : baseFilter;

  let query = Reel.find(filter)
    .select('-likes -comments')
    .populate('user', 'username profilePicture')
    .sort({ createdAt: -1, _id: -1 });
  // One extra row tells us whether there is another page.
  query = legacyPaging ? query.skip(skip).limit(limit) : query.limit(limit + 1);
  const rows = await query.lean();

  const hasMore = legacyPaging ? undefined : rows.length > limit;
  const reels = legacyPaging ? rows : rows.slice(0, limit);

  const reelIds = reels.map((r) => r._id);
  const [currentUser, followingIds, likedSet, savedReelsSet] = await Promise.all([
    User.findById(userId).select('repostedReels').lean(),
    graph.getFollowingIds(userId),
    engagement.likedIdSet(reelIds, userId),
    engagement.savedIdSet(reelIds, userId),
  ]);
  const followingIdsSet = new Set(followingIds);
  const repostedReelsSet = new Set(
    (currentUser?.repostedReels || []).map((entry) => entry.reel.toString())
  );

  // Helper to construct proper video URL
  const getProperVideoUrl = (reel) => {
    if (!reel.videoUrl || reel.videoUrl.startsWith('undefined') || reel.videoUrl.includes('.s3.')) {
      if (reel.videoKey) {
        return `${CDN_BASE_URL}/${reel.videoKey}`;
      }
    }
    return reel.videoUrl;
  };

  // Add isLiked AND isFollowing flags
  const reelsWithStatus = reels.map((reel) => {
    const fixedUrl = getProperVideoUrl(reel);
    const { videoKey, ...reelWithoutKey } = reel;

    const isLiked = likedSet.has(reel._id.toString());

    // Check if user saved this reel
    const isSaved = savedReelsSet.has(reel._id.toString());

    // Check if user already reposted this reel
    const isReposted = repostedReelsSet.has(reel._id.toString());

    // ⭐ Check if user is following the reel creator
    const isFollowing = reel.user && reel.user._id
      ? followingIdsSet.has(reel.user._id.toString())
      : false;

    return {
      ...reelWithoutKey,
      videoUrl: fixedUrl,
      isLiked,
      isSaved,
      isReposted,
      user: {
        ...reel.user,
        isFollowing // ⭐ Add isFollowing to user object
      }
    };
  });

  if (legacyPaging) {
    const totalReels = await Reel.countDocuments(baseFilter);
    return res.status(200).json({
      success: true,
      data: reelsWithStatus,
      pagination: { page, limit, totalPages: Math.ceil(totalReels / limit), totalReels },
    });
  }

  res.status(200).json({
    success: true,
    data: reelsWithStatus,
    nextCursor: hasMore ? encodeCursor(reels[reels.length - 1]) : null,
    hasMore,
  });
});

/**
 * ======================================================
 * EXPLORE REELS
 * GET /api/v1/reels/explore?before=&limit=
 * ======================================================
 * Ranked reels from accounts the viewer doesn't follow
 * (services/ranking.service.js). Page with nextCursor as `before`.
 */
exports.getExploreReels = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const limit = parseLimit(req.query.limit, { def: 30, max: 60 });
  const before = typeof req.query.before === 'string' ? req.query.before : null;
  res.set('Cache-Control', 'no-store, private');

  const page = await ranking.getRankedPage(userId, { mode: 'explore_reels', cursor: before, limit });
  if (!page) return res.status(200).json({ success: true, data: [], nextCursor: null, hasMore: false });

  // Authors blocked or muted since the ranking was made drop out.
  const excluded = new Set(await access.getFeedExcludedAuthorIds(userId));
  const rows = await Reel.find({ _id: { $in: page.ids }, isActive: { $ne: false } })
    .select('-likes -comments -videoKey')
    .populate('user', 'username profilePicture')
    .lean();
  const byId = new Map(rows.map((r) => [r._id.toString(), r]));
  const reels = page.ids
    .map((id) => byId.get(id))
    .filter((r) => r && r.user && !excluded.has(r.user._id.toString()));

  const ids = reels.map((r) => r._id);
  const [likedSet, savedSet] = await Promise.all([
    engagement.likedIdSet(ids, userId),
    engagement.savedIdSet(ids, userId),
  ]);
  res.status(200).json({
    success: true,
    data: reels.map((r) => ({
      ...r,
      isLiked: likedSet.has(r._id.toString()),
      isSaved: savedSet.has(r._id.toString()),
      user: { ...r.user, isFollowing: false },
    })),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  });
});

/**
 * ======================================================
 * GET SINGLE REEL - ⭐ UPDATED WITH isFollowing
 * GET /api/v1/reels/:reelId
 * ======================================================
 */
exports.getReel = catchAsync(async (req, res) => {
  const userId = req.user.id;
  await access.loadViewable(Reel, req.params.reelId, userId);
  const reel = await Reel.findById(req.params.reelId)
    .select('-likes -comments')
    .populate('user', 'username profilePicture')
    .lean();

  if (!reel) {
    return res.status(404).json({
      success: false,
      message: 'Reel not found',
    });
  }

  // Fix broken videoUrl
  if (!reel.videoUrl || reel.videoUrl.startsWith('undefined') || reel.videoUrl.includes('.s3.')) {
    if (reel.videoKey) {
      reel.videoUrl = `${CDN_BASE_URL}/${reel.videoKey}`;
    }
  }

  reel.isLiked = (await engagement.likedIdSet([reel._id], userId)).size > 0;

  // ⭐ Add isFollowing flag using User model
  if (reel.user && reel.user._id && reel.user._id.toString() !== userId.toString()) {
    reel.user.isFollowing = await graph.isFollowing(userId, reel.user._id);
  } else {
    reel.user.isFollowing = false;
  }

  res.status(200).json({
    success: true,
    data: reel,
  });
});

/**
 * ======================================================
 * GET USER'S REELS - ⭐ UPDATED WITH isFollowing
 * GET /api/v1/reels/user/:userId
 * ======================================================
 */
exports.getUserReels = catchAsync(async (req, res) => {
  const targetUserId = req.params.userId;
  const currentUserId = req.user.id;

  const owner = mongoose.isValidObjectId(targetUserId)
    ? await User.findById(targetUserId).select('isPrivate').lean()
    : null;
  if (!owner) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  await access.assertCanView(currentUserId, owner);

  const result = await reelService.getUserReelsWithReposts(
    targetUserId,
    currentUserId
  );
  const ownReels = result.ownReels;
  // Reposted reels whose author is hidden from me (private / blocked)
  // are left out.
  const hiddenSet = new Set(await access.getHiddenAuthorIds(currentUserId));
  const repostedReels = result.repostedReels.filter(
    (reel) => !hiddenSet.has((reel.user?._id || reel.user)?.toString())
  );

  // ⭐ Check if current user follows the target user
  let isFollowingUser = false;
  if (targetUserId !== currentUserId.toString()) {
    isFollowingUser = await graph.isFollowing(currentUserId, targetUserId);
  }

  const likedSet = await engagement.likedIdSet(
    [...ownReels, ...repostedReels].map((r) => r._id),
    currentUserId
  );

  const decorate = (reel) => {
    let fixedVideoUrl = reel.videoUrl;
    if (!reel.videoUrl || reel.videoUrl.startsWith('undefined') || reel.videoUrl.includes('.s3.')) {
      if (reel.videoKey) {
        fixedVideoUrl = `${CDN_BASE_URL}/${reel.videoKey}`;
      }
    }

    return {
      ...reel,
      videoUrl: fixedVideoUrl,
      isLiked: likedSet.has(reel._id.toString()),
      user: {
        ...reel.user,
        isFollowing: isFollowingUser, // ⭐ Add isFollowing
      },
    };
  };

  const merged = [...ownReels.map(decorate), ...repostedReels.map(decorate)].sort((a, b) => {
    const aTime = new Date(a.isRepost ? a.repostedAt : a.createdAt);
    const bTime = new Date(b.isRepost ? b.repostedAt : b.createdAt);
    return bTime - aTime;
  });

  res.status(200).json({
    success: true,
    data: merged,
  });
});

/**
 * ======================================================
 * LIKE / UNLIKE REEL
 * PUT /api/v1/reels/:reelId/like
 * ======================================================
 */
exports.toggleLike = catchAsync(async (req, res) => {
  const { reelId } = req.params;
  const userId = req.user.id;

  const target = await access.loadViewable(Reel, reelId, userId);
  const result = await engagement.toggleLike(Reel, reelId, userId);
  if (!result) {
    return res.status(404).json({
      success: false,
      message: 'Reel not found',
    });
  }

  const io = req.app.get('io');
  access.emitForOwner(io, target.user, 'reel_like_updated', {
    reelId,
    userId,
    ...result,
  });

  const ownerId = target.user._id.toString();
  if (io && result.liked && ownerId !== userId.toString()) {
    io.to(ownerId).emit('notification', {
      type: 'REEL_LIKE',
      from: userId,
      reelId,
      text: 'liked your reel',
    });
  }

  return res.status(200).json({ success: true, data: result });
});

/**
 * ======================================================
 * INCREMENT VIEW COUNT
 * PUT /api/v1/reels/:reelId/view
 * ======================================================
 */
exports.incrementView = catchAsync(async (req, res) => {
  const { reelId } = req.params;

  const viewed = await access.loadViewable(Reel, reelId, req.user.id);

  const counted = await claimView(reelId, req.user.id);
  if (counted) analytics.track('reel_view', req.user.id, { owner: viewed.user?._id || viewed.user });
  const reel = counted
    ? await Reel.findByIdAndUpdate(
        reelId,
        { $inc: { viewsCount: 1 } },
        { new: true, projection: { viewsCount: 1 } }
      ).lean()
    : await Reel.findById(reelId).select('viewsCount').lean();

  if (!reel) {
    return res.status(404).json({
      success: false,
      message: 'Reel not found',
    });
  }

  res.status(200).json({
    success: true,
    data: {
      viewsCount: reel.viewsCount,
    },
  });
});

/**
 * ======================================================
 * DELETE REEL (OWNER ONLY)
 * DELETE /api/v1/reels/:reelId
 * ======================================================
 */
exports.deleteReel = catchAsync(async (req, res) => {
  const { reelId } = req.params;
  const userId = req.user.id;

  const reel = await Reel.findById(reelId).select('+videoKey');

  if (!reel) {
    return res.status(404).json({
      success: false,
      message: 'Reel not found',
    });
  }

  if (reel.user.toString() !== userId.toString()) {
    return res.status(403).json({
      success: false,
      message: 'Not authorized to delete this reel',
    });
  }

  // Video + thumbnail in S3, comments, reposts, saves.
  await contentDeletion.deleteReel(reel._id);

  const io = req.app.get('io');
  if (io) {
    io.emit('reel_deleted', { reelId });
  }

  logger.debug('✅ Reel deleted:', reelId);

  res.status(200).json({
    success: true,
    message: 'Reel deleted successfully',
  });
});

// Comment documents store the body as `content`; reel comments were
// once embedded with `text`, which app versions already installed still
// read. Send both, and never the likes array.
const toReelComment = ({ likes, ...c }) => ({ ...c, text: c.content });

/**
 * ======================================================
 * GET REEL COMMENTS
 * GET /api/v1/reels/:reelId/comments
 * ======================================================
 */
exports.getComments = catchAsync(async (req, res) => {
  const { reelId } = req.params;

  await access.loadViewable(Reel, reelId, req.user.id);

  // Oldest first, as when comments were stored on the reel itself.
  const comments = await Comment.find({ reel: reelId })
    .sort({ createdAt: 1, _id: 1 })
    .populate('user', 'username profilePicture')
    .lean();

  res.status(200).json({
    success: true,
    results: comments.length,
    data: comments.map(toReelComment),
  });
});

/**
 * ======================================================
 * ADD COMMENT TO REEL
 * POST /api/v1/reels/:reelId/comments
 * ======================================================
 */
exports.addComment = catchAsync(async (req, res) => {
  const { reelId } = req.params;
  const { text } = req.body;
  const userId = req.user.id;

  if (!text || !text.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Comment text is required',
    });
  }

  const reel = await access.loadViewable(Reel, reelId, userId);

  const comment = await Comment.create({
    reel: reelId,
    user: userId,
    // Abusive words are masked (utils/wordFilter.js).
    content: filterText(text.trim()).text,
  });
  await Reel.updateOne({ _id: reelId }, { $inc: { commentsCount: 1 } });
  analytics.track('comment_created', userId, { owner: reel.user?._id || reel.user, props: { on: 'reel' } });
  await comment.populate('user', 'username profilePicture');
  const newComment = toReelComment(comment.toObject());

  const io = req.app.get('io');
  if (io) {
    const ownerId = reel.user._id.toString();
    if (ownerId !== userId.toString()) {
      io.to(ownerId).emit('notification', {
        type: 'REEL_COMMENT',
        from: userId,
        reelId,
        text: 'commented on your reel',
      });
    }
  }

  logger.debug('✅ Comment added to reel:', reelId);

  res.status(201).json({
    success: true,
    data: newComment,
  });
});

/**
 * ======================================================
 * TOGGLE SAVE REEL
 * PUT /api/v1/reels/:reelId/save
 * ======================================================
 */
exports.toggleSaveReel = catchAsync(async (req, res) => {
  const { reelId } = req.params;
  const userId = req.user.id;

  await access.loadViewable(Reel, reelId, userId);

  const result = await reelService.toggleSaveReel(reelId, userId);

  if (!result) {
    return res.status(404).json({
      success: false,
      message: 'Reel not found',
    });
  }

  res.status(200).json({
    success: true,
    data: result,
  });
});

/**
 * ======================================================
 * GET SAVED REELS
 * GET /api/v1/reels/saved
 * ======================================================
 */
exports.getSavedReels = catchAsync(async (req, res) => {
  const hidden = new Set(await access.getHiddenAuthorIds(req.user.id));
  const visible = (await reelService.getSavedReels(req.user.id)).filter(
    (reel) => !hidden.has((reel.user?._id || reel.user)?.toString())
  );
  const liked = await engagement.likedIdSet(visible.map((r) => r._id), req.user.id);
  const reels = visible.map((reel) => ({
    ...reel,
    isLiked: liked.has(reel._id.toString()),
    isSaved: true,
  }));

  res.status(200).json({
    success: true,
    results: reels.length,
    data: reels,
  });
});

/**
 * ======================================================
 * REPOST A REEL
 * POST /api/v1/reels/:reelId/repost
 * ======================================================
 */
exports.repostReel = catchAsync(async (req, res) => {
  const { reelId } = req.params;
  const userId = req.user.id;

  await access.loadViewable(Reel, reelId, userId);
  await access.assertRepostable(Reel, reelId, userId);

  const result = await reelService.repostReelToProfile(reelId, userId);

  if (!result) {
    return res.status(404).json({
      success: false,
      message: 'Reel not found',
    });
  }

  const { originalOwnerId, alreadyReposted } = result;

  if (!alreadyReposted && originalOwnerId && originalOwnerId.toString() !== userId.toString()) {
    try {
      await notificationService.createNotification({
        recipient: originalOwnerId,
        sender: userId,
        type: 'repost',
        message: 'reposted your reel',
      });
    } catch (notifErr) {
      logger.error('Failed to create repost notification:', notifErr);
    }
  }

  res.status(201).json({
    success: true,
    data: { reelId, alreadyReposted },
  });
});

/* ======================================================
   INSIGHTS (owner only)
   GET /reels/:reelId/insights
====================================================== */
exports.getReelInsights = catchAsync(async (req, res) => {
  const { reelId } = req.params;
  const userId = String(req.user.id);
  if (!mongoose.isValidObjectId(reelId)) {
    return res.status(404).json({ success: false, message: 'Reel not found' });
  }
  const reel = await Reel.findById(reelId)
    .select('user likesCount commentsCount viewsCount createdAt')
    .lean();
  if (!reel || String(reel.user) !== userId) {
    return res.status(404).json({ success: false, message: 'Reel not found' });
  }

  const [saves, reposts, shares] = await Promise.all([
    Save.countDocuments({ target: reel._id, kind: 'Reel' }),
    User.countDocuments({ 'repostedReels.reel': reel._id }),
    Message.countDocuments({ sharedReel: reel._id, deletedForEveryone: { $ne: true } }),
  ]);
  const views = reel.viewsCount || 0;
  const interactions = (reel.likesCount || 0) + (reel.commentsCount || 0) + saves + reposts + shares;

  res.status(200).json({
    success: true,
    data: {
      postedAt: reel.createdAt,
      views,
      likes: reel.likesCount || 0,
      comments: reel.commentsCount || 0,
      saves,
      reposts,
      shares,
      // Interactions per view, 0–1 (null before anyone has watched).
      engagementRate: views ? Math.min(1, interactions / views) : null,
    },
  });
});
