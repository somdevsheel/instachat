const express = require('express');
const chatController = require('../../controllers/chat.controller');
const groupController = require('../../controllers/groupChat.controller');
const { protect } = require('../../middlewares/auth.middleware');

const router = express.Router();

// 🔒 Protect all chat routes
router.use(protect);

/**
 * ============================
 * ORDER MATTERS
 * ============================
 */

// 1️⃣ Get or create 1-1 chat
router.get('/with/:userId', chatController.getOrCreateChat);

// 2️⃣ Inbox (recent chats)
router.get('/', chatController.getRecentChats);

// 3️⃣ ✅ GET UNREAD MESSAGE COUNT
router.get('/unread-count', chatController.getUnreadCount);

// 4️⃣ ✅ MARK ALL MESSAGES AS READ
router.post('/mark-all-read', chatController.markAllMessagesAsRead);

// 5️⃣ Send message
router.post('/message', chatController.sendMessage);

// 6️⃣ Mark messages as read
router.post('/:chatId/read', chatController.markMessagesRead);

// 7️⃣ Delete message (me / everyone)
router.post(
  '/message/:messageId/delete',
  chatController.deleteMessage
);

// React to a message ({ emoji }; empty removes)
router.put('/message/:messageId/reaction', chatController.reactToMessage);

// Group chats (see groupChat.controller.js)
router.post('/groups', groupController.createGroup);
router.get('/:chatId/details', groupController.getChatDetails);
router.patch('/:chatId/group', groupController.renameGroup);
router.post('/:chatId/members', groupController.addMembers);
router.delete('/:chatId/members/:userId', groupController.removeMember);
router.put('/:chatId/admins/:userId', groupController.setAdmin);

// 8️⃣ Chat history
router.get('/:chatId', chatController.getChatHistory);

module.exports = router;