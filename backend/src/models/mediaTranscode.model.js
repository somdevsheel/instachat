const mongoose = require('mongoose');

/**
 * Outcome of the MediaConvert HLS job for one uploaded reel video.
 *
 * Keyed by the upload's S3 key, not the reel: transcoding starts when the
 * file lands in S3, so the job can finish before the app has created the
 * reel. createReel reads this to pick up a finished stream; the media
 * webhook (controllers/mediaEvents.controller.js) writes it.
 */
const mediaTranscodeSchema = new mongoose.Schema(
  {
    videoKey: { type: String, required: true, unique: true },
    status: { type: String, enum: ['ready', 'failed'], required: true },
    hlsUrl: String,
    jobId: String,
    error: String,
  },
  { timestamps: true }
);

module.exports = mongoose.model('MediaTranscode', mediaTranscodeSchema);
