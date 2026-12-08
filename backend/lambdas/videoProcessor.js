const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');

const fs = require('fs');
const { execFile } = require('child_process');
const { randomUUID } = require('crypto');
const { forEachObject, originalUpload } = require('./events');

// ffmpeg-static bundles a Linux ffmpeg binary in the image (see Dockerfile).
// Without it (local runs), use whatever ffmpeg is on PATH.
let FFMPEG = 'ffmpeg';
try {
  FFMPEG = require('ffmpeg-static') || FFMPEG;
} catch {
  /* not installed: use PATH */
}

/* ======================================================
   AWS CLIENT
====================================================== */
const s3 = new S3Client({
  region: process.env.AWS_REGION,
});

/* ======================================================
   HANDLER
====================================================== */
exports.handler = (event) =>
  forEachObject(event, async ({ bucket, key }) => {
    const upload = originalUpload(key);
    // Only original post videos (not the thumbnails this writes).
    if (!upload || upload.kind !== 'videos') return;

    console.log('Processing video:', key);
    const id = randomUUID();
    const localVideoPath = `/tmp/${id}.mp4`;
    const localThumbPath = `/tmp/${id}.jpg`;

    try {
      await downloadFromS3(bucket, key, localVideoPath);
      await extractThumbnail(localVideoPath, localThumbPath);

      const thumbKey = `users/${upload.userId}/posts/videos/thumbnails/${upload.name}.jpg`;
      await uploadToS3(bucket, thumbKey, fs.readFileSync(localThumbPath), 'image/jpeg');
      console.log(`Thumbnail uploaded: ${thumbKey}`);
    } finally {
      // /tmp survives between invocations of a warm container.
      for (const p of [localVideoPath, localThumbPath]) fs.rmSync(p, { force: true });
    }
  });

/* ======================================================
   HELPERS
====================================================== */

const downloadFromS3 = async (bucket, key, outputPath) => {
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });

  const response = await s3.send(command);
  const writeStream = fs.createWriteStream(outputPath);

  await new Promise((resolve, reject) => {
    response.Body.pipe(writeStream);
    response.Body.on('error', reject);
    writeStream.on('finish', resolve);
  });
};

const runFfmpeg = (args) =>
  new Promise((resolve, reject) => {
    execFile(FFMPEG, args, { timeout: 60000 }, (err, stdout, stderr) =>
      err ? reject(new Error(`ffmpeg failed: ${err.message}\n${String(stderr).slice(-2000)}`)) : resolve()
    );
  });

/** One 640px-wide JPEG frame, from 1s in (or the first frame of shorter clips). */
const extractThumbnail = async (videoPath, outputPath) => {
  for (const at of ['1', '0']) {
    fs.rmSync(outputPath, { force: true });
    await runFfmpeg([
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', at, '-i', videoPath,
      '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '3',
      outputPath,
    ]);
    if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) return;
  }
  throw new Error('ffmpeg produced no frame');
};

const uploadToS3 = async (bucket, key, buffer, contentType) => {
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    CacheControl: 'public, max-age=31536000, immutable',
  });

  await s3.send(command);
};
