const express = require('express');
const router = express.Router();
const groupController = require('../../controllers/group.controller');
const { protect } = require('../../middlewares/auth.middleware');

router.get('/', protect, groupController.getGroups);
router.post('/', protect, groupController.createGroup);
router.get('/:groupId', protect, groupController.getGroupById);
router.patch('/:groupId', protect, groupController.updateGroup);
router.delete('/:groupId', protect, groupController.deleteGroup);
router.put('/:groupId/membership', protect, groupController.toggleMembership);
router.delete('/:groupId/members/:userId', protect, groupController.removeMember);
router.get('/:groupId/posts', protect, groupController.getGroupPosts);
router.post('/:groupId/posts', protect, groupController.createGroupPost);
router.delete('/:groupId/posts/:postId', protect, groupController.deleteGroupPost);

module.exports = router;
