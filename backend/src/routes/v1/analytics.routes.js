const express = require('express');
const router = express.Router();

const analyticsController = require('../../controllers/analytics.controller');
const { protect } = require('../../middlewares/auth.middleware');

router.post('/events', protect, analyticsController.recordEvents);

module.exports = router;
