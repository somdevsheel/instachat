const Post = require('../models/Post');
const Reel = require('../models/Reel');
const Story = require('../models/Story');
const Comment = require('../models/Comment');
const User = require('../models/user.model');
const Notification = require('../models/notification.model');
const MediaTranscode = require('../models/mediaTranscode.model');
const engagement = require('./engagement.service');
const {
  urlToKey,
  derivedKeys,
  collectMediaKeys,
  deleteS3Keys,
  deleteS3Prefixes,
  reelHlsPrefix,
} = require('../utils/s3Media');

/**
 * ======================================================
 * CONTENT DELETION
 * ======================================================
 * Deleting a post / reel / story removes it everywhere — not just the
 * DB document: its media in S3 (incl. Lambda-generated variants), its
 * comments, other users' reposts and saves of it, and notifications
 * pointing at it. Used by both the owner's delete and admin delete.
 */

const deletePost = async (postId) => {
  const post = await Post.findById(postId).select('media repostOf').lean();
  if (!post) return false;

  const repostIds = await Post.find({ repostOf: post._id }).distinct('_id');
  await Promise.all([
    Post.deleteOne({ _id: post._id }),
    Comment.deleteMany({ post: post._id }),
    Post.deleteMany({ repostOf: post._id }),
    Notification.deleteMany({ post: post._id }),
    engagement.removeForTargets([post._id, ...repostIds]),
  ]);

  // Reposts have no media of their own.
  if (!post.repostOf) await deleteS3Keys(collectMediaKeys(post.media));
  return true;
};

const deleteReel = async (reelId) => {
  // '+videoKey' alone: mixing it with a field list drops the hidden field.
  const reel = await Reel.findById(reelId).select('+videoKey').lean();
  if (!reel) return false;

  const repostIds = await Post.find({ repostOf: reel._id }).distinct('_id');
  await Promise.all([
    Reel.deleteOne({ _id: reel._id }),
    Comment.deleteMany({ reel: reel._id }),
    Post.deleteMany({ repostOf: reel._id }),
    engagement.removeForTargets([reel._id, ...repostIds]),
    User.updateMany(
      { 'repostedReels.reel': reel._id },
      { $pull: { repostedReels: { reel: reel._id } } }
    ),
  ]);

  await Promise.all([
    deleteS3Keys([reel.videoKey, ...derivedKeys(reel.videoKey), urlToKey(reel.thumbnailUrl)]),
    deleteS3Prefixes([reelHlsPrefix(reel.videoKey)]),
    MediaTranscode.deleteMany({ videoKey: reel.videoKey }),
  ]);
  return true;
};

const deleteStory = async (storyId) => {
  const story = await Story.findById(storyId).select('media').lean();
  if (!story) return false;

  await Story.deleteOne({ _id: story._id });
  // Out of any highlights; a highlight left empty goes too.
  const Highlight = require('../models/highlight.model');
  await Highlight.updateMany({ stories: story._id }, { $pull: { stories: story._id } });
  await Highlight.updateMany({ cover: story._id }, { $set: { cover: null } });
  await Highlight.deleteMany({ stories: { $size: 0 } });
  await deleteS3Keys(collectMediaKeys(story.media));
  return true;
};

module.exports = { deletePost, deleteReel, deleteStory };
