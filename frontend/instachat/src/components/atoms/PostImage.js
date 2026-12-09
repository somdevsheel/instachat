import React, { useState } from 'react';
import { Image } from 'react-native';
import { mediaSources } from '@instachat/shared/src/utils/mediaSources';

/**
 * A post photo (or a video's poster frame): shows the resized copy when the
 * post has one and switches to the original if that copy isn't there yet.
 * `size`: 'full' for the feed, 'grid' for tiles and previews.
 */
const PostImage = ({ media, size = 'full', style, fallbackElement = null, ...rest }) => {
  const { src, fallback } = mediaSources(media, size);
  const [useFallback, setUseFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const uri = useFallback ? fallback : src;

  if (!uri || failed) return fallbackElement;

  return (
    <Image
      {...rest}
      source={{ uri }}
      style={style}
      onError={() => (!useFallback && fallback ? setUseFallback(true) : setFailed(true))}
    />
  );
};

export default PostImage;
