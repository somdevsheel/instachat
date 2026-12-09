/**
 * ======================================================
 * CONTENT MODERATION
 * ======================================================
 * 1. Upload scanning: new post and story images are checked with
 *    Amazon Rekognition (DetectModerationLabels) when
 *    MODERATION_SCAN=rekognition. Anything at or above
 *    MODERATION_MIN_CONFIDENCE (default 80) is filed as an automatic
 *    report for the admin queue. If MODERATION_AUTO_REMOVE_CONFIDENCE is
 *    set, content at or above it is also taken down at once and counts
 *    as a strike. Scans run after the response, so they never slow or
 *    fail an upload.
 * 2. Strikes: every confirmed violation (an admin removing content,
 *    warning or suspending over a report, or an automatic takedown) adds
 *    one. At MODERATION_STRIKE_LIMIT (default 3; 0 = never) the account
 *    is banned automatically.
 * 3. Device blocks: banning an account blocks every device id it was
 *    seen on (see models/blockedDevice.model.js).
 */
const User = require('../models/user.model');
const Session = require('../models/session.model');
const Report = require('../models/report.model');
const BlockedDevice = require('../models/blockedDevice.model');
const logger = require('../utils/logger');

const disconnect = (userId) => {
  try {
    require('./socket.service').getIO().in(String(userId)).disconnectSockets(true);
  } catch {
    // No socket server (tests, scripts): nothing to disconnect.
  }
};

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_KNOWN_DEVICES = 20;

/* =========================
   DEVICES
========================= */

/** The request's X-Device-Id, or null if missing or malformed. */
const deviceIdOf = (req) => {
  const raw = req?.get ? req.get('X-Device-Id') : null;
  const id = typeof raw === 'string' ? raw.trim() : '';
  return DEVICE_ID_RE.test(id) ? id : null;
};

const isDeviceBlocked = async (deviceId) => {
  if (!deviceId) return false;
  return Boolean(await BlockedDevice.exists({ deviceId }));
};

/** Remembers that this account used this device (most recent last). */
const rememberDevice = async (userId, deviceId) => {
  if (!userId || !deviceId) return;
  await User.updateOne({ _id: userId }, { $pull: { knownDevices: deviceId } });
  await User.updateOne(
    { _id: userId },
    { $push: { knownDevices: { $each: [deviceId], $slice: -MAX_KNOWN_DEVICES } } }
  );
};

/** Blocks every device the account was seen on. Returns how many. */
const blockDevicesOf = async (userId, reason = '') => {
  const user = await User.findById(userId).select('+knownDevices').lean();
  const fromSessions = await Session.find({ user: userId, deviceId: { $ne: null } }).distinct(
    'deviceId'
  );
  const ids = [...new Set([...(user?.knownDevices || []), ...fromSessions])].filter(Boolean);
  if (!ids.length) return 0;
  await BlockedDevice.bulkWrite(
    ids.map((deviceId) => ({
      updateOne: {
        filter: { deviceId },
        update: { $setOnInsert: { deviceId, user: userId, reason: String(reason).slice(0, 500) } },
        upsert: true,
      },
    }))
  );
  return ids.length;
};

const unblockDevicesOf = async (userId) => {
  const { deletedCount } = await BlockedDevice.deleteMany({ user: userId });
  return deletedCount || 0;
};

/* =========================
   STRIKES
========================= */

const strikeLimit = () => {
  const n = parseInt(process.env.MODERATION_STRIKE_LIMIT ?? '3', 10);
  return Number.isFinite(n) && n >= 0 ? n : 3;
};

/**
 * Bans the account and blocks its devices. Callers disconnect sockets
 * (socket.service) themselves, to keep this module free of io.
 */
const banAccount = async (userId, reason) => {
  await User.updateOne({ _id: userId }, { isBanned: true, banReason: reason });
  await blockDevicesOf(userId, reason);
};

/**
 * Adds a strike. Returns { strikes, banned }: banned is true if this
 * strike reached the limit and the account was banned.
 */
const addStrike = async (userId, reason = '') => {
  if (!userId) return { strikes: 0, banned: false };
  const user = await User.findByIdAndUpdate(
    userId,
    {
      $inc: { moderationStrikes: 1 },
      $push: {
        strikeHistory: { $each: [{ reason: String(reason).slice(0, 300), at: new Date() }], $slice: -50 },
      },
    },
    { new: true }
  )
    .select('moderationStrikes isBanned role')
    .lean();
  if (!user) return { strikes: 0, banned: false };

  const limit = strikeLimit();
  const isStaff = user.role === 'admin' || user.role === 'superadmin';
  if (limit > 0 && !user.isBanned && !isStaff && user.moderationStrikes >= limit) {
    await banAccount(userId, `Banned automatically after ${user.moderationStrikes} violations`);
    disconnect(userId);
    logger.warn('Account auto-banned for repeat violations', { userId: String(userId) });
    return { strikes: user.moderationStrikes, banned: true };
  }
  return { strikes: user.moderationStrikes, banned: false };
};

/* =========================
   UPLOAD SCANNING
========================= */

const scanEnabled = () => String(process.env.MODERATION_SCAN || '').toLowerCase() === 'rekognition';

const confidenceEnv = (name, fallback) => {
  const n = parseFloat(process.env[name]);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : fallback;
};

let rekognition = null;
const rekognitionClient = () => {
  if (!rekognition) {
    const { RekognitionClient } = require('@aws-sdk/client-rekognition');
    rekognition = new RekognitionClient({
      region: process.env.MODERATION_REGION || process.env.AWS_REGION,
      maxAttempts: 3,
    });
  }
  return rekognition;
};

// Test seam: lets tests replace the Rekognition call.
let detectLabels = async (key) => {
  const { DetectModerationLabelsCommand } = require('@aws-sdk/client-rekognition');
  const out = await rekognitionClient().send(
    new DetectModerationLabelsCommand({
      Image: { S3Object: { Bucket: process.env.AWS_BUCKET_NAME, Name: key } },
      MinConfidence: confidenceEnv('MODERATION_MIN_CONFIDENCE', 80),
    })
  );
  return (out.ModerationLabels || []).map((l) => ({
    name: l.Name,
    parent: l.ParentName || '',
    confidence: l.Confidence || 0,
  }));
};
const setDetector = (fn) => {
  detectLabels = fn;
};

// Rekognition top-level categories -> report reasons.
const REASON_BY_CATEGORY = {
  'Explicit Nudity': 'nudity',
  Explicit: 'nudity',
  Suggestive: 'nudity',
  'Non-Explicit Nudity of Intimate parts and Kissing': 'nudity',
  'Swimwear or Underwear': 'nudity',
  Violence: 'violence',
  'Visually Disturbing': 'violence',
  'Hate Symbols': 'hate_speech',
  Drugs: 'other',
  'Drugs & Tobacco': 'other',
  Tobacco: 'other',
  Alcohol: 'other',
  'Alcoholic Beverages': 'other',
  Gambling: 'other',
  'Rude Gestures': 'harassment',
};

// Labels that are reported but never auto-removed (legal, just
// sensitive): only reported when MODERATION_REPORT_MILD=on.
const MILD = new Set(['Suggestive', 'Swimwear or Underwear', 'Alcohol', 'Alcoholic Beverages', 'Tobacco', 'Gambling', 'Drugs & Tobacco']);

const categoryOf = (label) => label.parent || label.name;

/**
 * Scans one stored image. Returns { flagged, labels, top } where top is
 * the most confident label that counts.
 */
const scanImage = async (key) => {
  const labels = await detectLabels(key);
  const reportMild = String(process.env.MODERATION_REPORT_MILD || '').toLowerCase() === 'on';
  const counted = labels.filter((l) => reportMild || !MILD.has(categoryOf(l)));
  const top = counted.sort((a, b) => b.confidence - a.confidence)[0] || null;
  return { flagged: Boolean(top), labels, top };
};

const TARGET_FIELD = { post: 'targetPost', story: 'targetStory', reel: 'targetReel' };

/**
 * Scans newly created content. Never throws: failures are logged.
 * @param {'post'|'story'} type
 * @param {object} doc the created Post or Story
 * @returns {Promise<null|{report, removed, strike}>}
 */
const scanNewContent = async (type, doc) => {
  if (!scanEnabled() || !doc) return null;
  try {
    const media = doc.media || {};
    if (media.type !== 'image') return null; // video scanning: see DEPLOYMENT §4.15
    const key = type === 'post' ? media.originalKey : media.key;
    if (!key) return null;

    const { flagged, labels, top } = await scanImage(key);
    if (!flagged) return null;

    const ownerId = doc.user?._id || doc.user;
    const summary = labels
      .slice(0, 5)
      .map((l) => `${l.name} ${Math.round(l.confidence)}%`)
      .join(', ');

    const removeAt = confidenceEnv('MODERATION_AUTO_REMOVE_CONFIDENCE', 0);
    const remove = removeAt > 0 && top.confidence >= removeAt && !MILD.has(categoryOf(top));

    const report = await Report.create({
      source: 'auto',
      targetType: type,
      [TARGET_FIELD[type]]: doc._id,
      targetUser: ownerId,
      reason: REASON_BY_CATEGORY[categoryOf(top)] || 'other',
      description: `Automatic scan: ${summary}`,
      scanLabels: labels.slice(0, 20),
      ...(remove
        ? {
            status: 'resolved',
            actionTaken: 'content_removed',
            reviewedAt: new Date(),
            adminNotes: `Removed automatically (confidence ≥ ${removeAt}%)`,
          }
        : {}),
    });

    let strike = null;
    if (remove) {
      const contentDeletion = require('./contentDeletion.service');
      if (type === 'post') await contentDeletion.deletePost(doc._id);
      else await contentDeletion.deleteStory(doc._id);
      strike = await addStrike(ownerId, `Automatic removal: ${top.name}`);
      if (strike.banned) disconnect(ownerId);
    }

    logger.info('Upload flagged by moderation scan', {
      type,
      id: String(doc._id),
      label: top.name,
      confidence: Math.round(top.confidence),
      removed: remove,
    });
    return { report, removed: remove, strike };
  } catch (err) {
    logger.error('Moderation scan failed', { type, id: String(doc?._id), error: err.message });
    return null;
  }
};

module.exports = {
  deviceIdOf,
  isDeviceBlocked,
  rememberDevice,
  blockDevicesOf,
  unblockDevicesOf,
  banAccount,
  addStrike,
  strikeLimit,
  scanEnabled,
  scanImage,
  scanNewContent,
  setDetector,
};
