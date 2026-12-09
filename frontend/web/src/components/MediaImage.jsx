import React, { useState } from 'react';
import { mediaSources } from '@instachat/shared';

// Feed column is at most ~600px wide; grid tiles are a third of the column.
export const SIZES = {
  full: '(max-width: 767px) 100vw, 600px',
  grid: '(max-width: 767px) 33vw, 300px',
  thumb: '64px',
};

/**
 * <img> for post media: picks resized copies via srcset when the post has
 * them, loads lazily, and falls back to the original (then `placeholder`)
 * if a copy is missing.
 */
export default function MediaImage({
  media,
  size = 'full',
  alt = '',
  className,
  eager = false,
  placeholder = null,
  width,
  height,
  onClick,
}) {
  const { src, srcSet, fallback } = mediaSources(media, size === 'full' ? 'full' : 'grid');
  const [stage, setStage] = useState(0); // 0 resized, 1 original, 2 failed

  const current = stage === 0 ? src : stage === 1 ? fallback : null;
  if (!current) return placeholder;

  return (
    <img
      className={className}
      src={current}
      srcSet={stage === 0 ? srcSet : undefined}
      sizes={stage === 0 && srcSet ? SIZES[size] : undefined}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      width={width}
      height={height}
      onClick={onClick}
      onError={() => setStage((s) => (s === 0 && fallback ? 1 : 2))}
    />
  );
}
