import React from 'react';
import { Link } from 'react-router-dom';
import { splitHashtags } from '../utils/hashtags.js';

/** Caption text with #hashtags linking to their /tags/:tag page. */
export default function CaptionText({ text }) {
  return splitHashtags(text).map((part, i) =>
    part.tag ? (
      <Link
        key={i}
        to={`/tags/${encodeURIComponent(part.tag)}`}
        className="hashtag-link"
        onClick={(e) => e.stopPropagation()}
      >
        {part.text}
      </Link>
    ) : (
      <React.Fragment key={i}>{part.text}</React.Fragment>
    )
  );
}
