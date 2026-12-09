const mongoose = require('mongoose');

/**
 * ======================================================
 * ANALYTICS EVENT
 * ======================================================
 * One product event: server-side (signup, post_created, profile_view…)
 * or sent by the apps in batches (screen_view, share…). See
 * services/analytics.service.js for the allowed names.
 *
 * `owner` is the account whose content or profile the event is about,
 * so creator insights can count "views of my profile/reels" cheaply.
 *
 * Expires after ANALYTICS_RETENTION_DAYS (default 180). Changing the
 * value later needs the TTL index updated (collMod) or rebuilt.
 */
const RETENTION_DAYS = Math.max(parseInt(process.env.ANALYTICS_RETENTION_DAYS || '180', 10) || 180, 1);

const analyticsEventSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, maxlength: 64 },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    platform: { type: String, enum: ['web', 'ios', 'android', 'mobile', 'server'], default: 'server' },
    props: { type: mongoose.Schema.Types.Mixed, default: undefined },
    at: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

analyticsEventSchema.index({ at: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 3600 });
analyticsEventSchema.index({ name: 1, at: -1 });
analyticsEventSchema.index({ owner: 1, name: 1, at: -1 }, { partialFilterExpression: { owner: { $type: 'objectId' } } });
analyticsEventSchema.index({ user: 1, at: -1 });

module.exports = mongoose.model('AnalyticsEvent', analyticsEventSchema);
