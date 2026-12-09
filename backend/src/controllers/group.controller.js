/**
 * ======================================================
 * COMMUNITY GROUPS
 * ======================================================
 *   GET    /groups?q=&filter=mine          list / search
 *   POST   /groups                         { name, description?, coverImageKey? }
 *   GET    /groups/:groupId                detail (members, isMember, isAdmin)
 *   PATCH  /groups/:groupId                admins: { name?, description?, coverImageKey? (null removes) }
 *   DELETE /groups/:groupId                creator only; removes its posts
 *   PUT    /groups/:groupId/membership     join / leave (the creator can't leave)
 *   DELETE /groups/:groupId/members/:userId   admins remove someone
 *   GET    /groups/:groupId/posts?before=  the group's feed (anyone can read)
 *   POST   /groups/:groupId/posts          members: { text?, imageKey? }
 *   DELETE /groups/:groupId/posts/:postId  author or admin
 *
 * Groups are public. Blocked people (either way) are left out of member
 * lists and feeds.
 */
const mongoose = require('mongoose');
const Group = require('../models/Group');
const GroupPost = require('../models/GroupPost');
const catchAsync = require('../utils/catchAsync');
const getPagination = require('../utils/pagination');
const escapeRegex = require('../utils/escapeRegex');
const str = require('../utils/str');
const graph = require('../services/graph.service');
const notificationService = require('../services/notification.service');
const { verifyUploadedMedia } = require('../utils/verifyUpload');
const { deleteS3Keys } = require('../utils/s3Media');
const { encodeCursor, decodeCursor, olderThan, parseLimit } = require('../utils/cursor');
const logger = require('../utils/logger');

const CDN_BASE_URL =
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

const idOf = (v) => String(v?._id || v);
const notFound = (res) => res.status(404).json({ success: false, message: 'Group not found' });
const bad = (res, message) => res.status(400).json({ success: false, message });
const MAX_ADMIN_NOTIFY = 20;

const isAdmin = (group, userId) =>
  idOf(group.creator) === userId || (group.admins || []).some((a) => idOf(a) === userId);

const loadGroup = async (groupId) => {
  if (!mongoose.isValidObjectId(groupId)) return null;
  return Group.findById(groupId);
};

/** Validates an uploaded image key; returns { key, url } or null. */
const imageFromKey = async (key, userId) => {
  await verifyUploadedMedia(key, userId, 'image');
  return { key, url: `${CDN_BASE_URL}/${key}` };
};

/* ======================================================
   CREATE
====================================================== */
exports.createGroup = catchAsync(async (req, res) => {
  const { name, description, coverImageKey } = req.body || {};
  const userId = req.user.id;

  if (typeof name !== 'string' || !name.trim()) return bad(res, 'Group name is required');

  const cover = coverImageKey ? await imageFromKey(coverImageKey, userId) : null;
  const group = await Group.create({
    name: name.trim(),
    description: str(description) || '',
    coverImage: cover?.url || null,
    coverKey: cover?.key || null,
    creator: userId,
    members: [userId],
    admins: [userId],
  });

  await group.populate('creator', 'username profilePicture');
  res.status(201).json({
    success: true,
    data: { ...group.toObject(), membersCount: 1, isMember: true, isAdmin: true },
  });
});

/* ======================================================
   LIST / SEARCH
====================================================== */
exports.getGroups = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { limit, skip } = getPagination(req.query);
  const blocked = await graph.getBlockedEitherWayIds(userId);

  const filter = { creator: { $nin: blocked } };
  const q = str(req.query.q);
  if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };
  if (req.query.filter === 'mine') filter.members = userId;

  // sort=popular: most members first (ties: newest); default newest.
  const groups =
    req.query.sort === 'popular'
      ? await Group.populate(
          await Group.aggregate([
            // aggregate() doesn't cast ids like find() does.
            { $match: Group.find().cast(Group, { ...filter }) },
            { $addFields: { _membersCount: { $size: '$members' } } },
            { $sort: { _membersCount: -1, createdAt: -1 } },
            { $skip: skip },
            { $limit: limit },
            { $project: { _membersCount: 0 } },
          ]),
          { path: 'creator', select: 'username profilePicture' }
        )
      : await Group.find(filter)
          .populate('creator', 'username profilePicture')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean();

  res.status(200).json({
    success: true,
    data: groups.map((g) => ({
      ...g,
      membersCount: g.members.length,
      isMember: g.members.some((m) => idOf(m) === userId),
      isAdmin: isAdmin(g, userId),
      members: undefined,
      admins: undefined,
      coverKey: undefined,
    })),
  });
});

/* ======================================================
   DETAIL
====================================================== */
exports.getGroupById = catchAsync(async (req, res) => {
  const userId = req.user.id;
  if (!mongoose.isValidObjectId(req.params.groupId)) return notFound(res);

  const group = await Group.findById(req.params.groupId)
    .populate('creator', 'username profilePicture')
    .populate('members', 'username profilePicture')
    .lean();
  if (!group) return notFound(res);

  const blocked = new Set((await graph.getBlockedEitherWayIds(userId)).map(String));
  if (blocked.has(idOf(group.creator))) return notFound(res);

  res.status(200).json({
    success: true,
    data: {
      ...group,
      coverKey: undefined,
      members: group.members.filter((m) => !blocked.has(idOf(m))),
      admins: (group.admins || []).map(idOf),
      membersCount: group.members.length,
      isMember: group.members.some((m) => idOf(m) === userId),
      isAdmin: isAdmin(group, userId),
      isCreator: idOf(group.creator) === userId,
    },
  });
});

/* ======================================================
   EDIT
====================================================== */
exports.updateGroup = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);
  if (!isAdmin(group, userId)) {
    return res.status(403).json({ success: false, message: 'Only group admins can edit the group' });
  }

  const { name, description, coverImageKey } = req.body || {};
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) return bad(res, 'Group name is required');
    group.name = name.trim();
  }
  if (description !== undefined) group.description = str(description);

  let oldCoverKey = null;
  if (coverImageKey !== undefined) {
    oldCoverKey = group.coverKey;
    const cover = coverImageKey ? await imageFromKey(coverImageKey, userId) : null;
    group.coverImage = cover?.url || null;
    group.coverKey = cover?.key || null;
  }

  await group.save();
  if (oldCoverKey && oldCoverKey !== group.coverKey) await deleteS3Keys([oldCoverKey]);

  req.params.groupId = String(group._id);
  return exports.getGroupById(req, res);
});

/* ======================================================
   DELETE
====================================================== */
exports.deleteGroup = catchAsync(async (req, res) => {
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);
  if (idOf(group.creator) !== req.user.id) {
    return res.status(403).json({ success: false, message: 'Only the creator can delete the group' });
  }
  const posts = await GroupPost.find({ group: group._id }).select('image').lean();
  await deleteS3Keys([group.coverKey, ...posts.map((p) => p.image?.key)]);
  await GroupPost.deleteMany({ group: group._id });
  await Group.deleteOne({ _id: group._id });
  res.status(200).json({ success: true, message: 'Group deleted' });
});

/* ======================================================
   JOIN / LEAVE
====================================================== */
exports.toggleMembership = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);

  const isMember = group.members.some((m) => idOf(m) === userId);
  if (isMember && idOf(group.creator) === userId) {
    return bad(res, "You created this group, so you can't leave it. Delete it instead.");
  }
  if (!isMember && (await graph.isBlockedEitherWay(userId, idOf(group.creator)))) {
    return notFound(res);
  }

  if (isMember) {
    group.members.pull(userId);
    group.admins.pull(userId);
  } else {
    group.members.push(userId);
  }
  await group.save();

  res.status(200).json({
    success: true,
    data: { isMember: !isMember, membersCount: group.members.length },
  });
});

/* ======================================================
   REMOVE A MEMBER
====================================================== */
exports.removeMember = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { userId: targetId } = req.params;
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);
  if (!isAdmin(group, userId)) {
    return res.status(403).json({ success: false, message: 'Only group admins can remove members' });
  }
  if (targetId === idOf(group.creator)) return bad(res, "The group's creator can't be removed");
  if (!group.members.some((m) => idOf(m) === targetId)) {
    return res.status(404).json({ success: false, message: 'Not a member' });
  }
  group.members.pull(targetId);
  group.admins.pull(targetId);
  await group.save();
  res.status(200).json({ success: true, data: { membersCount: group.members.length } });
});

/* ======================================================
   GROUP POSTS
====================================================== */
const POST_POPULATE = { path: 'author', select: 'username profilePicture' };

exports.getGroupPosts = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);

  const limit = parseLimit(req.query.limit, { def: 20, max: 50 });
  const cursor = decodeCursor(req.query.before);
  const blocked = await graph.getBlockedEitherWayIds(userId);

  const rows = await GroupPost.find({
    group: group._id,
    author: { $nin: blocked },
    ...(cursor ? olderThan(cursor) : {}),
  })
    .populate(POST_POPULATE)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const posts = hasMore ? rows.slice(0, limit) : rows;
  const admin = isAdmin(group, userId);
  res.status(200).json({
    success: true,
    data: posts.map((p) => ({
      ...p,
      image: p.image ? { url: p.image.url } : null,
      canDelete: admin || idOf(p.author) === userId,
    })),
    nextCursor: hasMore ? encodeCursor(posts[posts.length - 1]) : null,
    hasMore,
  });
});

exports.createGroupPost = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);
  if (!group.members.some((m) => idOf(m) === userId)) {
    return res.status(403).json({ success: false, message: 'Join the group to post' });
  }

  const text = str(req.body?.text).slice(0, 2000);
  const imageKey = req.body?.imageKey;
  if (!text && !imageKey) return bad(res, 'Write something or add a photo');

  const image = imageKey ? await imageFromKey(imageKey, userId) : undefined;
  const post = await GroupPost.create({ group: group._id, author: userId, text, image });
  await post.populate(POST_POPULATE);

  // Let the admins know (not every member: that's what the feed is for).
  const admins = [...new Set([idOf(group.creator), ...(group.admins || []).map(idOf)])]
    .filter((id) => id !== userId)
    .slice(0, MAX_ADMIN_NOTIFY);
  for (const recipient of admins) {
    notificationService
      .createNotification({
        recipient,
        sender: userId,
        type: 'group_post',
        group: group._id,
        message: `posted in ${group.name}`,
      })
      .catch((err) => logger.warn(`group_post notification failed: ${err.message}`));
  }

  const out = post.toObject();
  res.status(201).json({
    success: true,
    data: { ...out, image: out.image ? { url: out.image.url } : null, canDelete: true },
  });
});

exports.deleteGroupPost = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const group = await loadGroup(req.params.groupId);
  if (!group) return notFound(res);
  if (!mongoose.isValidObjectId(req.params.postId)) {
    return res.status(404).json({ success: false, message: 'Post not found' });
  }
  const post = await GroupPost.findOne({ _id: req.params.postId, group: group._id });
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
  if (idOf(post.author) !== userId && !isAdmin(group, userId)) {
    return res.status(403).json({ success: false, message: 'Not allowed' });
  }
  await deleteS3Keys([post.image?.key]);
  await GroupPost.deleteOne({ _id: post._id });
  res.status(200).json({ success: true, message: 'Post deleted' });
});
