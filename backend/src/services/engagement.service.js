/**
 * ======================================================
 * LIKES AND SAVES
 * ======================================================
 * Likes and saves are rows in their own collections (Like, Save), not
 * arrays inside posts, reels and users. Post/Reel `likesCount` is kept
 * in step: it only changes when a Like row is actually inserted or
 * removed, so concurrent taps can't double-count or lose a like.
 *
 * Callers check that the viewer may see the item (access.service)
 * before calling these.
 */
const Like = require('../models/like.model');
const Save = require('../models/save.model');

const DUPLICATE_KEY = 11000;

/** Ids (as strings) among `ids` that `userId` has liked. */
const likedIdSet = async (ids, userId) => {
  if (!userId || !ids.length) return new Set();
  const liked = await Like.find({ user: userId, target: { $in: ids } }).distinct('target');
  return new Set(liked.map(String));
};

/** Ids (as strings) among `ids` that `userId` has saved. */
const savedIdSet = async (ids, userId) => {
  if (!userId || !ids.length) return new Set();
  const saved = await Save.find({ user: userId, target: { $in: ids } }).distinct('target');
  return new Set(saved.map(String));
};

const countOf = async (Model, id) => {
  const doc = await Model.findById(id).select('likesCount').lean();
  return doc ? Math.max(0, doc.likesCount || 0) : null;
};

/**
 * Like or unlike a Post/Reel. Returns { liked, likesCount }, or null if
 * the item doesn't exist.
 */
const toggleLike = async (Model, targetId, userId) => {
  const removed = await Like.deleteOne({ target: targetId, user: userId });
  if (removed.deletedCount) {
    const doc = await Model.findOneAndUpdate(
      { _id: targetId },
      { $inc: { likesCount: -1 } },
      { new: true, projection: { likesCount: 1 } }
    ).lean();
    return doc ? { liked: false, likesCount: Math.max(0, doc.likesCount) } : null;
  }

  if (!(await Model.exists({ _id: targetId }))) return null;

  try {
    await Like.create({ target: targetId, user: userId, kind: Model.modelName });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
    // A concurrent request from this user liked it first.
    return { liked: true, likesCount: await countOf(Model, targetId) };
  }

  const doc = await Model.findOneAndUpdate(
    { _id: targetId },
    { $inc: { likesCount: 1 } },
    { new: true, projection: { likesCount: 1 } }
  ).lean();
  if (!doc) {
    // Deleted between the check and the like.
    await Like.deleteOne({ target: targetId, user: userId });
    return null;
  }
  return { liked: true, likesCount: doc.likesCount };
};

/** Save or unsave a Post/Reel for a user. Returns { saved }. */
const toggleSave = async (kind, targetId, userId) => {
  const removed = await Save.deleteOne({ user: userId, target: targetId });
  if (removed.deletedCount) return { saved: false };
  try {
    await Save.create({ user: userId, target: targetId, kind });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
  }
  return { saved: true };
};

/** Ids of a user's saved posts or reels, most recently saved first. */
const savedIds = async (userId, kind, limit = 200) =>
  (
    await Save.find({ user: userId, kind })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .select('target')
      .lean()
  ).map((s) => s.target);

/** Remove likes and saves of items that are being deleted. */
const removeForTargets = (ids) =>
  ids.length
    ? Promise.all([Like.deleteMany({ target: { $in: ids } }), Save.deleteMany({ target: { $in: ids } })])
    : Promise.resolve();

/**
 * Account deletion: undo this user's likes (fixing counts on what they
 * liked) and drop their saves. Returns nothing.
 */
const removeForUser = async (userId, { Post, Reel }) => {
  const likes = await Like.find({ user: userId }).select('target kind').lean();
  const byKind = { Post: [], Reel: [] };
  likes.forEach((l) => byKind[l.kind]?.push(l.target));
  await Promise.all([
    byKind.Post.length &&
      Post.updateMany({ _id: { $in: byKind.Post }, likesCount: { $gt: 0 } }, { $inc: { likesCount: -1 } }),
    byKind.Reel.length &&
      Reel.updateMany({ _id: { $in: byKind.Reel }, likesCount: { $gt: 0 } }, { $inc: { likesCount: -1 } }),
  ]);
  await Promise.all([Like.deleteMany({ user: userId }), Save.deleteMany({ user: userId })]);
};

module.exports = {
  likedIdSet,
  savedIdSet,
  toggleLike,
  toggleSave,
  savedIds,
  removeForTargets,
  removeForUser,
};
