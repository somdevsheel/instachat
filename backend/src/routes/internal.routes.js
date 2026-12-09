const express = require('express');
const catchAsync = require('../utils/catchAsync');
const { handleMediaEvent } = require('../controllers/mediaEvents.controller');

/**
 * Machine-to-machine endpoints (AWS -> API). Not for app clients; each
 * handler checks its own shared secret.
 */
const router = express.Router();

router.post('/media-events', catchAsync(handleMediaEvent));

module.exports = router;
