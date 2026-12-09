/**
 * Which URL to play for a reel.
 *
 * The API sends `videoUrl` (the original MP4) for every reel, plus
 * `hlsUrl` (adaptive stream) once MediaConvert has finished with it. Play
 * the stream when there is one; `mp4Only` is for falling back after the
 * stream failed to load.
 */
export const reelStreamUrl = (reel, { mp4Only = false } = {}) =>
  (!mp4Only && reel?.hlsUrl) || reel?.videoUrl || null;

export const isHlsUrl = (url) => typeof url === 'string' && /\.m3u8(\?|$)/i.test(url);
