import React from 'react';
import MediaImage from './MediaImage.jsx';

const Unavailable = (
  <div className="post-media post-media-fallback">
    <span>Image unavailable</span>
  </div>
);

/**
 * A post's photo or video. `size="grid"` for profile/explore/saved tiles:
 * smaller image copies, and a video shows its poster frame (or only its
 * metadata) instead of loading the whole file.
 */
export default function PostMedia({ media, caption, size = 'full' }) {
  if (!media?.variants?.original) return Unavailable;

  if (media.type === 'video') {
    const poster = media.variants.thumbnail || undefined;
    if (size === 'grid' && poster) {
      return <MediaImage media={media} size="grid" className="post-media" alt={caption || 'video'} placeholder={Unavailable} />;
    }
    return (
      <video
        className="post-media"
        src={media.variants.original}
        poster={poster}
        preload={size === 'grid' ? 'metadata' : 'auto'}
        controls={size !== 'grid'}
        muted={size === 'grid'}
        playsInline
      />
    );
  }

  return (
    <MediaImage
      media={media}
      size={size}
      className="post-media"
      alt={caption || 'post'}
      placeholder={Unavailable}
    />
  );
}
