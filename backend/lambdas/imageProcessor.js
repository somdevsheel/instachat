const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');
const sharp = require('sharp');
const { forEachObject, originalUpload } = require('./events');

/* ======================================================
   AWS CLIENT
====================================================== */
const s3 = new S3Client({
  region: process.env.AWS_REGION,
});

/* ======================================================
   IMAGE VARIANTS
====================================================== */
const IMAGE_SIZES = {
  thumbnail: 150,
  medium: 1080,
};

/* ======================================================
   HANDLER
====================================================== */
exports.handler = (event) =>
  forEachObject(event, async ({ bucket, key }) => {
    const upload = originalUpload(key);
    // Only original post images (not this function's own webp output).
    if (!upload || upload.kind !== 'images') return;

    console.log('Processing image:', key);
    const imageBuffer = await downloadFromS3(bucket, key);

    for (const [variant, width] of Object.entries(IMAGE_SIZES)) {
      const outputKey = `users/${upload.userId}/posts/images/${variant}/${upload.name}.webp`;
      const outputBuffer = await sharp(imageBuffer)
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();

      await uploadToS3(bucket, outputKey, outputBuffer, 'image/webp');
      console.log(`Uploaded ${variant}: ${outputKey}`);
    }
  });

/* ======================================================
   HELPERS
====================================================== */

const downloadFromS3 = async (bucket, key) => {
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });

  const response = await s3.send(command);
  return streamToBuffer(response.Body);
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

const streamToBuffer = (stream) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
