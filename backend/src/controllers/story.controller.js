const analytics = require('../services/analytics.service');
const moderation = require('../services/moderation.service');
const Story = require('../models/Story');
const User = require('../models/user.model');
const catchAsync = require('../utils/catchAsync');
const { verifyUploadedMedia } = require('../utils/verifyUpload');
const graph = require('../services/graph.service');
const access = require('../services/access.service');
const contentDeletion = require('../services/contentDeletion.service');
const logger = require('../utils/logger');
const mongoose = require('mongoose');
const Highlight = require('../models/highlight.model');
const Chat = require('../models/chat.model');
const notificationService = require('../services/notification.service');
const { encodeCursor, decodeCursor, olderThan, parseLimit } = require('../utils/cursor');

const MAX_MENTIONS = 10;
const MAX_HIGHLIGHT_STORIES = 100;
const str = (v) => String(v?._id || v);

/**
 * `mentions` from the client: usernames (with or without @) or user ids.
 * Returns the users that exist, excluding the author and anyone either
 * side has blocked.
 */
const resolveMentions = async (authorId, raw) => {
  // Multipart forms send a comma-separated string.
  if (typeof raw === 'string') raw = raw.split(',');
  if (!Array.isArray(raw) || !raw.length) return [];
  const items = [...new Set(raw.map((m) => String(m).trim().replace(/^@/, '')).filter(Boolean))].slice(
    0,
    MAX_MENTIONS
  );
  const ids = items.filter((m) => mongoose.isValidObjectId(m));
  const names = items.filter((m) => !mongoose.isValidObjectId(m)).map((m) => m.toLowerCase());
  const users = await User.find({ $or: [{ _id: { $in: ids } }, { username: { $in: names } }] })
    .select('_id username')
    .lean();
  const blocked = new Set(await graph.getBlockedEitherWayIds(authorId));
  return users.filter((u) => str(u._id) !== authorId && !blocked.has(str(u._id)));
};

/**
 * Can `viewerId` open this story? The owner always; otherwise not if
 * either has blocked the other, and then: while it's active, anyone
 * allowed to see the owner's content or mentioned in it; once expired,
 * only if it's in a highlight (and the owner's content is visible).
 */
const canViewStory = async (story, viewerId) => {
  const ownerId = str(story.user);
  if (ownerId === viewerId) return true;
  if (await graph.isBlockedEitherWay(ownerId, viewerId)) return false;
  const active = Story.isActive(story);
  if (active && (story.mentions || []).some((m) => str(m) === viewerId)) return true;
  const { allowed } = await access.checkAccess(viewerId, story.user);
  if (!allowed) return false;
  if (active) return true;
  return !!(await Highlight.exists({ stories: story._id }));
};

const CDN_BASE_URL =
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

/* ===========================
   CREATE STORY
   POST /api/v1/stories
=========================== */
exports.createStory = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { key, mediaType } = req.body;

  logger.debug('📸 Creating story:', { userId, key, mediaType });

  if (!key || !mediaType) {
    return res.status(400).json({
      success: false,
      message: 'key and mediaType are required',
    });
  }

  if (!['image', 'video'].includes(mediaType)) {
    return res.status(400).json({
      success: false,
      message: 'mediaType must be image or video',
    });
  }

  await verifyUploadedMedia(key, userId, mediaType);

  const mediaUrl = `${CDN_BASE_URL}/${key}`;
  const mentioned = await resolveMentions(userId, req.body.mentions);

  const story = await Story.create({
    user: userId,
    media: {
      type: mediaType,
      key: key,
      url: mediaUrl,
    },
    mentions: mentioned.map((u) => u._id),
  });

  // Image scan (MODERATION_SCAN), after the response; never fails the upload.
  setImmediate(() => moderation.scanNewContent('story', story));
  analytics.track('story_created', userId, { props: { mediaType } });

  await story.populate([
    { path: 'user', select: 'username profilePicture' },
    { path: 'mentions', select: 'username profilePicture' },
  ]);

  for (const u of mentioned) {
    notificationService
      .createNotification({
        recipient: u._id,
        sender: userId,
        type: 'story_mention',
        story: story._id,
        message: 'mentioned you in their story',
      })
      .catch((err) => logger.error('Story mention notification failed:', err.message));
  }

  logger.debug('✅ Story created:', story._id);

  res.status(201).json({
    success: true,
    data: story,
  });
});

/* ===========================
   GET STORY FEED
   GET /api/v1/stories/feed
=========================== */
exports.getStoryFeed = catchAsync(async (req, res) => {
  const userId = req.user.id;

  const [followingIds, mutedIds] = await Promise.all([
    graph.getFollowingIds(userId),
    graph.getMutedIds(userId),
  ]);
  const muted = new Set(mutedIds);

  const stories = await Story.find({
    // Muted people's stories don't appear in the tray.
    user: { $in: [...followingIds.filter((id) => !muted.has(id)), userId] },
    // Expired ones are in their owners' archives, not the tray.
    expiresAt: { $gt: new Date() },
  })
    .populate('user', 'username profilePicture')
    .populate('mentions', 'username profilePicture')
    .sort({ createdAt: -1 });

  const groupedStories = {};

  stories.forEach(story => {
    // 🔒 CRITICAL SAFETY CHECK
    if (!story.user || !story.user._id) {
      return; // skip broken story
    }

    const uid = story.user._id.toString();

    const isSeen =
      uid === userId
        ? true
        : Array.isArray(story.seenBy) &&
          story.seenBy.some(id => id.toString() === userId);

    if (!groupedStories[uid]) {
      groupedStories[uid] = {
        user: story.user,
        stories: [],
      };
    }

    groupedStories[uid].stories.push({
      ...story.toObject(),
      isSeen,
    });
  });

  res.status(200).json({
    success: true,
    results: Object.keys(groupedStories).length,
    data: Object.values(groupedStories),
  });
});

/* ===========================
   DELETE STORY
   DELETE /api/v1/stories/:id
=========================== */
exports.deleteStory = catchAsync(async (req, res) => {
  const story = await Story.findById(req.params.id);

  if (!story) {
    return res.status(404).json({
      success: false,
      message: 'Story not found',
    });
  }

  // Only owner can delete
  if (story.user.toString() !== req.user.id) {
    return res.status(403).json({
      success: false,
      message: 'Not authorized',
    });
  }

  // Removes the media from S3 too, not just the DB record.
  await contentDeletion.deleteStory(story._id);

  res.status(200).json({
    success: true,
    message: 'Story deleted',
  });
});

/* ===========================
   MARK STORIES AS SEEN
   POST /api/v1/stories/seen
=========================== */
exports.markStoriesSeen = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { storyIds } = req.body;

  if (!Array.isArray(storyIds) || storyIds.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'storyIds array is required',
    });
  }

  const hidden = await access.getHiddenAuthorIds(userId);
  await Story.updateMany(
    {
      _id: { $in: storyIds },
      // Don't mark own stories, or ones I'm not allowed to see
      user: { $ne: userId, $nin: hidden },
    },
    { $addToSet: { seenBy: userId } }
  );

  res.status(200).json({
    success: true,
    message: 'Stories marked as seen',
  });
});

/* ===========================
   GET STORY VIEWERS (WITH REACTIONS)
   GET /api/v1/stories/:id/viewers
=========================== */
exports.getStoryViewers = async (req, res) => {
  try {
    const story = await Story.findById(req.params.id)
      .populate('seenBy', 'username profilePicture')
      .populate('reactions.user', 'username profilePicture')
      .select('seenBy user reactions');

    if (!story) {
      return res.status(404).json({
        success: false,
        message: 'Story not found',
      });
    }

    // Only story owner can view viewers
    if (story.user.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized',
      });
    }

    // Create a map of reactions by user ID for quick lookup
    const reactionsMap = new Map();
    if (story.reactions && story.reactions.length > 0) {
      story.reactions.forEach(reaction => {
        if (reaction.user && reaction.user._id) {
          reactionsMap.set(reaction.user._id.toString(), {
            type: reaction.emoji, // Using 'emoji' field from your schema
            createdAt: reaction.createdAt,
          });
        }
      });
    }

    // Combine viewers with their reactions
    const viewersWithReactions = (story.seenBy || []).map(viewer => {
      const viewerId = viewer._id.toString();
      const reaction = reactionsMap.get(viewerId);

      return {
        _id: viewer._id,
        username: viewer.username,
        profilePicture: viewer.profilePicture,
        // Add reaction data if exists
        reaction: reaction
          ? {
              type: reaction.type,
              createdAt: reaction.createdAt,
            }
          : null,
      };
    });

    // Sort: users with reactions first, then by reaction time (most recent first)
    viewersWithReactions.sort((a, b) => {
      // Users with reactions come first
      if (a.reaction && !b.reaction) return -1;
      if (!a.reaction && b.reaction) return 1;

      // If both have reactions, sort by reaction time (most recent first)
      if (a.reaction && b.reaction) {
        return new Date(b.reaction.createdAt) - new Date(a.reaction.createdAt);
      }

      // Neither has reactions, maintain original order
      return 0;
    });

    return res.status(200).json({
      success: true,
      count: viewersWithReactions.length,
      data: viewersWithReactions,
    });
  } catch (error) {
    logger.error('Error getting story viewers:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

/* ===========================
   REACT TO STORY
   POST /api/v1/stories/:id/react
=========================== */
exports.reactToStory = async (req, res) => {
  try {
    const userId = req.user.id;
    const { reaction } = req.body; // reaction = emoji

    if (!reaction || typeof reaction !== 'string' || reaction.length > 16) {
      return res.status(400).json({
        success: false,
        message: 'Reaction emoji is required',
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Story not found' });
    }
    const story = await Story.findById(req.params.id);

    // Only stories you can open, and only while they're in the tray.
    if (!story || !Story.isActive(story) || !(await canViewStory(story, userId))) {
      return res.status(404).json({
        success: false,
        message: 'Story not found',
      });
    }

    // Initialize reactions array if it doesn't exist
    if (!story.reactions) {
      story.reactions = [];
    }

    // Remove previous reaction by same user
    story.reactions = story.reactions.filter(
      r => r.user.toString() !== userId
    );

    // Add new reaction
    story.reactions.push({
      user: userId,
      emoji: reaction,
      createdAt: new Date(),
    });

    await story.save();

    return res.status(200).json({
      success: true,
      message: 'Reaction added',
    });
  } catch (error) {
    logger.error('Error reacting to story:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

/* ===========================
   GET STORY REACTIONS
   GET /api/v1/stories/:id/reactions
=========================== */
exports.getStoryReactions = async (req, res) => {
  try {
    const story = await Story.findById(req.params.id).populate(
      'reactions.user',
      'username profilePicture'
    );

    if (!story) {
      return res.status(404).json({
        success: false,
        message: 'Story not found',
      });
    }

    // Like viewers, who reacted is only visible to the story's owner.
    if (story.user.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized',
      });
    }

    return res.status(200).json({
      success: true,
      data: story.reactions || [],
    });
  } catch (error) {
    logger.error('Error getting story reactions:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};
/* ===========================
   GET ONE STORY
   GET /api/v1/stories/:id
   (from a mention notification, a highlight or a reply)
=========================== */
exports.getStory = catchAsync(async (req, res) => {
  const viewerId = req.user.id;
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Story not found' });
  }
  const story = await Story.findById(req.params.id)
    .populate('user', 'username profilePicture isPrivate')
    .populate('mentions', 'username profilePicture')
    .lean();
  if (!story || !story.user || !(await canViewStory(story, viewerId))) {
    return res.status(404).json({ success: false, message: 'Story not found' });
  }
  const isOwner = str(story.user) === viewerId;
  const { seenBy, reactions, ...rest } = story;
  res.status(200).json({
    success: true,
    data: {
      ...rest,
      isActive: Story.isActive(story),
      isSeen: isOwner || (seenBy || []).some((id) => str(id) === viewerId),
      ...(isOwner ? { viewersCount: (seenBy || []).length } : {}),
    },
  });
});

/* ===========================
   ARCHIVE (my stories, newest first, expired included)
   GET /api/v1/stories/archive?before=<cursor>&limit=
=========================== */
exports.getArchive = catchAsync(async (req, res) => {
  const limit = parseLimit(req.query.limit, { def: 30, max: 60 });
  const cursor = decodeCursor(req.query.before);
  const rows = await Story.find({ user: req.user.id, ...(cursor ? olderThan(cursor) : {}) })
    .select('media mentions expiresAt createdAt')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  res.status(200).json({
    success: true,
    data: page.map((s) => ({ ...s, isActive: Story.isActive(s) })),
    nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null,
    hasMore,
  });
});

/* ===========================
   REPLY TO A STORY (as a direct message to its owner)
   POST /api/v1/stories/:id/reply   { text }
=========================== */
exports.replyToStory = catchAsync(async (req, res, next) => {
  const viewerId = req.user.id;
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ success: false, message: 'text is required' });
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Story not found' });
  }
  const story = await Story.findById(req.params.id).select('user mentions expiresAt').lean();
  if (!story || !Story.isActive(story) || !(await canViewStory(story, viewerId))) {
    return res.status(404).json({ success: false, message: 'Story not found' });
  }
  const ownerId = str(story.user);
  if (ownerId === viewerId) {
    return res.status(400).json({ success: false, message: "You can't reply to your own story" });
  }

  let chat = await Chat.findOne({
    isGroup: false,
    participants: { $size: 2, $all: [viewerId, ownerId] },
  }).select('_id');
  if (!chat) {
    chat = await Chat.create({ isGroup: false, participants: [viewerId, ownerId] });
  }

  // Sent like any message (sockets, unread counts, push) via the chat API.
  req.body = { chatId: String(chat._id), receiverId: ownerId, text, storyId: String(story._id) };
  return require('./chat.controller').sendMessage(req, res, next);
});

/* ===========================
   HIGHLIGHTS
=========================== */
const HIGHLIGHT_POPULATE = [
  { path: 'cover', select: 'media' },
  { path: 'stories', select: 'media' },
];

const highlightView = (h, { withStories = false } = {}) => {
  const cover = h.cover || h.stories?.[0] || null;
  return {
    _id: h._id,
    user: h.user,
    title: h.title,
    cover: cover ? { _id: cover._id, media: cover.media } : null,
    count: (h.stories || []).length,
    createdAt: h.createdAt,
    updatedAt: h.updatedAt,
    ...(withStories ? { stories: h.stories } : {}),
  };
};

/** The ids, if they're all stories by `userId`; else null. */
const ownStoryIds = async (userId, raw) => {
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw.map(String))];
  if (!ids.every((id) => mongoose.isValidObjectId(id))) return null;
  const found = await Story.countDocuments({ _id: { $in: ids }, user: userId });
  return found === ids.length ? ids : null;
};

const normalizeTitle = (t) => (typeof t === 'string' ? t.trim().slice(0, 30) : '');

// GET /api/v1/stories/highlights/user/:userId
exports.getUserHighlights = catchAsync(async (req, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId)) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  const owner = await User.findById(userId).select('isPrivate').lean();
  if (!owner) return res.status(404).json({ success: false, message: 'User not found' });
  await access.assertCanView(req.user.id, { _id: userId, isPrivate: owner.isPrivate });

  const highlights = await Highlight.find({ user: userId })
    .populate(HIGHLIGHT_POPULATE)
    .sort({ createdAt: 1 })
    .lean();
  res.status(200).json({ success: true, data: highlights.map((h) => highlightView(h)) });
});

// GET /api/v1/stories/highlights/:id  (with its stories, oldest first)
exports.getHighlight = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Highlight not found' });
  }
  const h = await Highlight.findById(req.params.id)
    .populate('cover', 'media')
    .populate({
      path: 'stories',
      select: 'media mentions createdAt expiresAt user',
      populate: { path: 'mentions', select: 'username profilePicture' },
      options: { sort: { createdAt: 1 } },
    })
    .populate('user', 'username profilePicture isPrivate')
    .lean();
  if (!h || !h.user) return res.status(404).json({ success: false, message: 'Highlight not found' });
  try {
    await access.assertCanView(req.user.id, h.user);
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ success: false, message: 'Highlight not found' });
    throw err;
  }
  const { isPrivate, ...user } = h.user;
  const view = highlightView(h, { withStories: true });
  view.stories = view.stories.map((s) => ({ ...s, user, isActive: Story.isActive(s) }));
  res.status(200).json({ success: true, data: { ...view, user } });
});

// POST /api/v1/stories/highlights   { title, storyIds, coverStoryId? }
exports.createHighlight = catchAsync(async (req, res) => {
  const me = req.user.id;
  const title = normalizeTitle(req.body?.title);
  if (!title) return res.status(400).json({ success: false, message: 'title is required' });
  const ids = await ownStoryIds(me, req.body?.storyIds);
  if (!ids || !ids.length) {
    return res.status(400).json({ success: false, message: 'Pick at least one of your stories' });
  }
  if (ids.length > MAX_HIGHLIGHT_STORIES) {
    return res.status(400).json({ success: false, message: `At most ${MAX_HIGHLIGHT_STORIES} stories` });
  }
  const cover = req.body?.coverStoryId && ids.includes(String(req.body.coverStoryId)) ? req.body.coverStoryId : null;
  if ((await Highlight.countDocuments({ user: me })) >= 100) {
    return res.status(400).json({ success: false, message: 'You have too many highlights' });
  }
  const h = await Highlight.create({ user: me, title, stories: ids, cover });
  const full = await Highlight.findById(h._id).populate(HIGHLIGHT_POPULATE).lean();
  res.status(201).json({ success: true, data: highlightView(full) });
});

// PATCH /api/v1/stories/highlights/:id
//   { title?, addStoryIds?, removeStoryIds?, coverStoryId? }
exports.updateHighlight = catchAsync(async (req, res) => {
  const me = req.user.id;
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Highlight not found' });
  }
  const h = await Highlight.findOne({ _id: req.params.id, user: me });
  if (!h) return res.status(404).json({ success: false, message: 'Highlight not found' });

  if (req.body?.title !== undefined) {
    const title = normalizeTitle(req.body.title);
    if (!title) return res.status(400).json({ success: false, message: 'title is required' });
    h.title = title;
  }
  if (req.body?.addStoryIds !== undefined) {
    const add = await ownStoryIds(me, req.body.addStoryIds);
    if (!add) return res.status(400).json({ success: false, message: 'Only your own stories can be added' });
    const current = new Set(h.stories.map(str));
    add.filter((id) => !current.has(id)).forEach((id) => h.stories.push(id));
  }
  if (Array.isArray(req.body?.removeStoryIds)) {
    const remove = new Set(req.body.removeStoryIds.map(String));
    h.stories = h.stories.filter((id) => !remove.has(str(id)));
  }
  if (h.stories.length > MAX_HIGHLIGHT_STORIES) {
    return res.status(400).json({ success: false, message: `At most ${MAX_HIGHLIGHT_STORIES} stories` });
  }
  if (req.body?.coverStoryId !== undefined) {
    const cover = req.body.coverStoryId ? String(req.body.coverStoryId) : null;
    if (cover && !h.stories.some((id) => str(id) === cover)) {
      return res.status(400).json({ success: false, message: 'The cover must be one of its stories' });
    }
    h.cover = cover;
  }
  if (h.cover && !h.stories.some((id) => str(id) === str(h.cover))) h.cover = null;

  // Removing every story removes the highlight.
  if (!h.stories.length) {
    await Highlight.deleteOne({ _id: h._id });
    return res.status(200).json({ success: true, data: null, deleted: true });
  }
  await h.save();
  const full = await Highlight.findById(h._id).populate(HIGHLIGHT_POPULATE).lean();
  res.status(200).json({ success: true, data: highlightView(full) });
});

// DELETE /api/v1/stories/highlights/:id   (the stories stay in the archive)
exports.deleteHighlight = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Highlight not found' });
  }
  const r = await Highlight.deleteOne({ _id: req.params.id, user: req.user.id });
  if (!r.deletedCount) return res.status(404).json({ success: false, message: 'Highlight not found' });
  res.status(200).json({ success: true });
});
