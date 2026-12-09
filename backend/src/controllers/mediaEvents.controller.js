const crypto = require('crypto');
const Reel = require('../models/Reel');
const MediaTranscode = require('../models/mediaTranscode.model');
const { reelHlsKey } = require('../utils/s3Media');
const logger = require('../utils/logger');

/**
 * ======================================================
 * MEDIA PIPELINE WEBHOOK
 * POST /api/v1/internal/media-events
 * ======================================================
 * MediaConvert "Job State Change" events, forwarded by an EventBridge API
 * destination (backend/lambdas/template.yaml). The reel transcoder tags
 * each job with userMetadata.videoKey; on COMPLETE the reel gets its HLS
 * URL, on ERROR the failure is recorded and the reel keeps playing its MP4.
 *
 * Auth: the X-Media-Webhook-Key header must equal MEDIA_WEBHOOK_SECRET.
 * With no secret configured the endpoint doesn't exist (404).
 * Unknown or unrelated events are acknowledged and ignored, so EventBridge
 * doesn't retry them.
 */
const REEL_UPLOAD_KEY = /^users\/[^/]+\/reels\/[^/]+\.[^./]+$/;

const CDN_BASE_URL = () =>
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

const sameSecret = (given, expected) => {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
};

exports.handleMediaEvent = async (req, res) => {
  const secret = process.env.MEDIA_WEBHOOK_SECRET;
  if (!secret) return res.status(404).json({ success: false, message: 'Not found' });
  if (!sameSecret(req.get('x-media-webhook-key'), secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const event = req.body || {};
  const detail = event.detail || {};
  const videoKey = detail.userMetadata?.videoKey;
  const status = detail.status;

  if (
    event.source !== 'aws.mediaconvert' ||
    !['COMPLETE', 'ERROR'].includes(status) ||
    typeof videoKey !== 'string' ||
    !REEL_UPLOAD_KEY.test(videoKey)
  ) {
    return res.status(202).json({ success: true, ignored: true });
  }

  if (status === 'COMPLETE') {
    // The URL is derived from the upload key, never taken from the event.
    const hlsUrl = `${CDN_BASE_URL()}/${reelHlsKey(videoKey)}`;
    await MediaTranscode.updateOne(
      { videoKey },
      { $set: { status: 'ready', hlsUrl, jobId: detail.jobId }, $unset: { error: '' } },
      { upsert: true }
    );
    const { modifiedCount } = await Reel.updateMany({ videoKey }, { $set: { hlsUrl } });
    logger.info('Reel HLS ready', { videoKey, reels: modifiedCount });
  } else {
    const error = String(detail.errorMessage || `MediaConvert error ${detail.errorCode || ''}`).slice(0, 500);
    // A late ERROR must not undo a stream that already finished (retried job).
    await MediaTranscode.updateOne(
      { videoKey, status: { $ne: 'ready' } },
      { $set: { status: 'failed', jobId: detail.jobId, error } },
      { upsert: true }
    ).catch((err) => {
      if (err.code !== 11000) throw err; // already 'ready': keep it
    });
    logger.warn('Reel transcoding failed; the MP4 stays in use', { videoKey, error });
  }

  res.status(200).json({ success: true });
};
