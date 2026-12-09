/**
 * Reel uploads -> adaptive HLS stream (fix.md item 27).
 *
 * Triggered by S3 "Object Created" events for users/U/reels/F.ext. Submits
 * a MediaConvert job that writes users/U/reels/hls/F/index.m3u8 plus three
 * renditions (1080, 720 and 480 wide) in 4-second segments. Players start
 * on a low rendition and step up, so reels start faster and use less data
 * than the original MP4.
 *
 * This function only starts the job. When MediaConvert finishes, its
 * "Job State Change" event goes through EventBridge to the API
 * (POST /api/v1/internal/media-events), which sets the reel's hlsUrl.
 * The job carries userMetadata.videoKey for that.
 */
const crypto = require('crypto');
const { forEachObject, reelUpload } = require('./events');

// Loaded on first use, so buildJob can be tested without the SDK installed.
let mediaconvert;
const client = () => {
  if (!mediaconvert) {
    const { MediaConvertClient, CreateJobCommand } = require('@aws-sdk/client-mediaconvert');
    mediaconvert = { client: new MediaConvertClient({}), CreateJobCommand };
  }
  return mediaconvert;
};

// Width only: MediaConvert scales height to keep the aspect ratio, after
// applying the phone's rotation flag (Rotate: AUTO below).
const RENDITIONS = [
  { width: 1080, maxBitrate: 4_500_000, quality: 8 },
  { width: 720, maxBitrate: 2_500_000, quality: 7 },
  { width: 480, maxBitrate: 1_000_000, quality: 7 },
];

const rendition = ({ width, maxBitrate, quality }) => ({
  NameModifier: `_${width}`,
  ContainerSettings: { Container: 'M3U8', M3u8Settings: {} },
  VideoDescription: {
    Width: width,
    ScalingBehavior: 'DEFAULT',
    AntiAlias: 'ENABLED',
    CodecSettings: {
      Codec: 'H_264',
      H264Settings: {
        RateControlMode: 'QVBR',
        QvbrSettings: { QvbrQualityLevel: quality },
        MaxBitrate: maxBitrate,
        QualityTuningLevel: 'SINGLE_PASS_HQ',
        SceneChangeDetect: 'TRANSITION_DETECTION',
        CodecProfile: 'HIGH',
        CodecLevel: 'AUTO',
        // 2s GOPs, closed, so every 4s segment starts on a keyframe.
        GopSize: 2,
        GopSizeUnits: 'SECONDS',
        GopClosedCadence: 1,
        FramerateControl: 'INITIALIZE_FROM_SOURCE',
        ParControl: 'INITIALIZE_FROM_SOURCE',
      },
    },
  },
  AudioDescriptions: [
    {
      AudioSourceName: 'Audio Selector 1',
      CodecSettings: {
        Codec: 'AAC',
        AacSettings: {
          Bitrate: 128000,
          CodingMode: 'CODING_MODE_2_0',
          SampleRate: 48000,
          CodecProfile: 'LC',
          RateControlMode: 'CBR',
        },
      },
    },
  ],
});

/** The CreateJob request for one uploaded reel. */
const buildJob = ({ bucket, key, roleArn, queueArn }) => {
  const reel = reelUpload(key);
  if (!reel) throw new Error(`Not a reel upload: ${key}`);
  return {
    Role: roleArn,
    ...(queueArn ? { Queue: queueArn } : {}),
    // Lambda retries of the same upload don't start a second job.
    ClientRequestToken: crypto.createHash('sha256').update(`${bucket}/${key}`).digest('hex'),
    UserMetadata: { app: 'instachat', videoKey: key },
    StatusUpdateInterval: 'SECONDS_60',
    Settings: {
      TimecodeConfig: { Source: 'ZEROBASED' },
      Inputs: [
        {
          FileInput: `s3://${bucket}/${key}`,
          TimecodeSource: 'ZEROBASED',
          VideoSelector: { Rotate: 'AUTO' },
          AudioSelectors: { 'Audio Selector 1': { DefaultSelection: 'DEFAULT' } },
        },
      ],
      OutputGroups: [
        {
          Name: 'HLS',
          OutputGroupSettings: {
            Type: 'HLS_GROUP_SETTINGS',
            HlsGroupSettings: {
              // -> index.m3u8 (master), index_1080.m3u8, index_1080_00001.ts, ...
              Destination: `s3://${bucket}/${reel.hlsPrefix}index`,
              SegmentLength: 4,
              MinSegmentLength: 0,
              SegmentControl: 'SEGMENTED_FILES',
              DirectoryStructure: 'SINGLE_DIRECTORY',
              ManifestDurationFormat: 'INTEGER',
              OutputSelection: 'MANIFESTS_AND_SEGMENTS',
              StreamInfResolution: 'INCLUDE',
              CodecSpecification: 'RFC_4281',
              ClientCache: 'ENABLED',
              ProgramDateTime: 'EXCLUDE',
            },
          },
          Outputs: RENDITIONS.map(rendition),
        },
      ],
    },
  };
};

exports.handler = (event) =>
  forEachObject(event, async ({ bucket, key }) => {
    if (!reelUpload(key)) return; // HLS output, thumbnails, anything else

    const job = buildJob({
      bucket,
      key,
      roleArn: process.env.MEDIACONVERT_ROLE_ARN,
      queueArn: process.env.MEDIACONVERT_QUEUE_ARN || undefined,
    });
    const mc = client();
    const { Job } = await mc.client.send(new mc.CreateJobCommand(job));
    console.log('MediaConvert job submitted', { key, jobId: Job?.Id });
  });

exports.buildJob = buildJob;
