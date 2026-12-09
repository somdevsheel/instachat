const catchAsync = require('../utils/catchAsync');
const analytics = require('../services/analytics.service');

/**
 * POST /api/v1/analytics/events
 * Body: { platform: 'web'|'ios'|'android', events: [{ name, props?, at? }] }
 * Unknown event names are dropped; the response says how many were kept.
 */
exports.recordEvents = catchAsync(async (req, res) => {
  const { events, platform } = req.body || {};
  if (!Array.isArray(events)) {
    return res.status(400).json({ success: false, message: 'events must be an array' });
  }
  const accepted = await analytics.recordClientEvents(req.user.id, events, platform);
  res.status(202).json({ success: true, accepted });
});

/** GET /api/v1/users/me/insights?days=7|30|90 */
exports.myInsights = catchAsync(async (req, res) => {
  const days = analytics.parseDays(req.query.days);
  const data = await analytics.creatorInsights(req.user.id, days);
  res.status(200).json({ success: true, data });
});

/** GET /api/v1/admin/analytics?days=7|30|90 */
exports.productOverview = catchAsync(async (req, res) => {
  const days = analytics.parseDays(req.query.days, [30, 7, 90]);
  const data = await analytics.productOverview(days);
  res.status(200).json({ success: true, data });
});
