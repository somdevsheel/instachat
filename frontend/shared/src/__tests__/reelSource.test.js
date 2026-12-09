import { describe, it, expect } from 'vitest';
import { reelStreamUrl, isHlsUrl } from '../utils/reelSource';

describe('reelStreamUrl', () => {
  const mp4 = 'https://cdn.test/users/u/reels/a.mp4';
  const hls = 'https://cdn.test/users/u/reels/hls/a/index.m3u8';

  it('prefers the HLS stream, falls back to the MP4', () => {
    expect(reelStreamUrl({ videoUrl: mp4, hlsUrl: hls })).toBe(hls);
    expect(reelStreamUrl({ videoUrl: mp4 })).toBe(mp4);
    expect(reelStreamUrl({ videoUrl: mp4, hlsUrl: hls }, { mp4Only: true })).toBe(mp4);
    expect(reelStreamUrl(null)).toBe(null);
  });

  it('recognises stream URLs', () => {
    expect(isHlsUrl(hls)).toBe(true);
    expect(isHlsUrl(`${hls}?v=1`)).toBe(true);
    expect(isHlsUrl(mp4)).toBe(false);
    expect(isHlsUrl(undefined)).toBe(false);
  });
});
