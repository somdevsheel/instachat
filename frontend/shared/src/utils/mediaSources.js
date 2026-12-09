// Picks the right copy of a post's media for display. Posts may carry resized
// copies from the image Lambda (variants.thumbnail 150px, variants.medium
// 1080px webp; a video's poster in thumbnail) when IMAGE_VARIANTS=on. They
// are written a few seconds after upload, so `fallback` is the original to
// switch to if a resized copy fails to load.

export const THUMBNAIL_WIDTH = 150;
export const MEDIUM_WIDTH = 1080;

/**
 * @param media  post.media ({ type, variants: { original, thumbnail, medium } })
 * @param size   'full' for the feed/detail view, 'grid' for tiles and previews
 * @returns {{ src, srcSet, fallback, isVideo }} srcSet only for web <img>.
 */
export function mediaSources(media, size = 'full') {
  const v = media?.variants || {};
  const original = v.original || null;
  const isVideo = media?.type === 'video';

  if (isVideo) {
    // Tiles show the poster frame if there is one; the player uses original.
    return { src: v.thumbnail || null, srcSet: undefined, fallback: null, isVideo };
  }

  const parts = [];
  if (v.thumbnail) parts.push(`${v.thumbnail} ${THUMBNAIL_WIDTH}w`);
  if (v.medium) parts.push(`${v.medium} ${MEDIUM_WIDTH}w`);

  // 150px is too small for anything but a tiny preview; tiles use the
  // srcSet so the browser picks by tile size and pixel density.
  const src = v.medium || (size === 'grid' ? v.thumbnail : null) || original;
  return {
    src,
    srcSet: parts.length ? parts.join(', ') : undefined,
    fallback: src !== original ? original : null,
    isVideo,
  };
}
