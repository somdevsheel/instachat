import { useCallback, useEffect, useState } from 'react';
import { reelStreamUrl, isHlsUrl, logger } from '@instachat/shared';

const NATIVE_HLS = 'application/vnd.apple.mpegurl';

/**
 * Attach a reel's best source to a <video> element.
 *
 * - MP4 (no stream yet, or fallback): set as the element's src.
 * - HLS where the browser plays it itself (Safari, iOS): same.
 * - HLS elsewhere: hls.js, loaded only when first needed.
 * If the stream fails, the reel falls back to its MP4.
 *
 * Returns { ready, onError }: `ready` is true once the element has a
 * source, so callers can start playback; pass `onError` to the <video>.
 */
export default function useReelVideo(videoRef, reel) {
  const [mp4Only, setMp4Only] = useState(false);
  const [ready, setReady] = useState(false);
  const src = reelStreamUrl(reel, { mp4Only });

  useEffect(() => {
    setMp4Only(false);
  }, [reel?._id]);

  useEffect(() => {
    const video = videoRef.current;
    setReady(false);
    if (!video || !src) return undefined;

    if (!isHlsUrl(src) || video.canPlayType(NATIVE_HLS)) {
      video.src = src;
      setReady(true);
      return () => {
        video.removeAttribute('src');
        video.load();
      };
    }

    let hls = null;
    let cancelled = false;
    import('hls.js/light')
      .then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) {
          setMp4Only(true);
          return;
        }
        // No worker: it would need a blob: worker-src in the CSP.
        hls = new Hls({ enableWorker: false, capLevelToPlayerSize: true });
        hls.on(Hls.Events.MANIFEST_PARSED, () => !cancelled && setReady(true));
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal || cancelled) return;
          logger.warn('Reel stream failed, playing the MP4 instead', data.details);
          hls.destroy();
          hls = null;
          setMp4Only(true);
        });
        hls.loadSource(src);
        hls.attachMedia(video);
      })
      .catch((err) => {
        logger.warn('Could not load the stream player', err);
        if (!cancelled) setMp4Only(true);
      });

    return () => {
      cancelled = true;
      if (hls) hls.destroy();
    };
  }, [videoRef, src]);

  // The element itself failing on a stream (e.g. Safari's player): use the MP4.
  const onError = useCallback(() => {
    if (isHlsUrl(src)) setMp4Only(true);
  }, [src]);

  return { ready, onError };
}
