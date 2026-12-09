const express = require('express');
const router = express.Router();

const { protect } = require('../../middlewares/auth.middleware');
const upload = require('../../middlewares/upload.middleware');

const {
  createStory,
  getStoryFeed,
  markStoriesSeen,
  getStoryViewers,
  reactToStory,
  getStoryReactions,
  deleteStory,
  getStory,
  getArchive,
  replyToStory,
  getUserHighlights,
  getHighlight,
  createHighlight,
  updateHighlight,
  deleteHighlight,
} = require('../../controllers/story.controller');

// CREATE STORY
router.post(
  '/',
  protect,
  upload.single('media'),
  createStory
);

// GET STORY FEED
router.get('/feed', protect, getStoryFeed);

// MARK SEEN
router.post('/seen', protect, markStoriesSeen);

// ARCHIVE (my stories, expired included)
router.get('/archive', protect, getArchive);

// HIGHLIGHTS
router.get('/highlights/user/:userId', protect, getUserHighlights);
router.post('/highlights', protect, createHighlight);
router.get('/highlights/:id', protect, getHighlight);
router.patch('/highlights/:id', protect, updateHighlight);
router.delete('/highlights/:id', protect, deleteHighlight);

// REPLY (sent as a direct message to the owner)
router.post('/:id/reply', protect, replyToStory);

// STORY VIEWERS
router.get('/:id/viewers', protect, getStoryViewers);

// DELETE STORY ✅
router.delete('/:id', protect, deleteStory);

// REACT
router.post('/:id/react', protect, reactToStory);

// GET REACTIONS
router.get('/:id/reactions', protect, getStoryReactions);

// ONE STORY (mention notifications, highlights)
router.get('/:id', protect, getStory);

module.exports = router;
