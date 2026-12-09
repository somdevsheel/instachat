import React from 'react';

/**
 * Grey placeholders shown while content loads, shaped like what's
 * coming so the page doesn't jump. Hidden from screen readers; the
 * container announces "Loading" once.
 */
export function PostSkeleton() {
  return (
    <div className="post-card skeleton-card" aria-hidden="true">
      <div className="skeleton-row">
        <span className="skeleton skeleton-circle" />
        <span className="skeleton skeleton-line" style={{ width: '35%' }} />
      </div>
      <span className="skeleton skeleton-media" />
      <span className="skeleton skeleton-line" style={{ width: '70%' }} />
      <span className="skeleton skeleton-line" style={{ width: '45%' }} />
    </div>
  );
}

export function FeedSkeleton({ count = 2 }) {
  return (
    <div role="status" aria-label="Loading posts">
      {Array.from({ length: count }, (_, i) => (
        <PostSkeleton key={i} />
      ))}
    </div>
  );
}

export function GridSkeleton({ count = 9, label = 'Loading' }) {
  return (
    <div className="profile-grid" role="status" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="profile-grid-item skeleton" aria-hidden="true" />
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 6, label = 'Loading' }) {
  return (
    <ul className="skeleton-list" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="skeleton-row" aria-hidden="true">
          <span className="skeleton skeleton-circle" />
          <span className="skeleton-stack">
            <span className="skeleton skeleton-line" style={{ width: `${60 + ((i * 13) % 30)}%` }} />
            <span className="skeleton skeleton-line" style={{ width: '25%' }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
