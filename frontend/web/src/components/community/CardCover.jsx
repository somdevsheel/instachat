import React, { useState } from 'react';

/**
 * Full-bleed cover at the top of a group/event/listing card: the photo, or a
 * tinted panel with the section's icon. Fixed aspect ratio so cards don't
 * jump as images load. `children` overlay the cover (date chip, badges).
 */
export default function CardCover({ src, icon, ratio = '16 / 9', children }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="card-cover" style={{ aspectRatio: ratio }}>
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <div className="card-cover-placeholder" aria-hidden="true">
          {icon}
        </div>
      )}
      {children}
    </div>
  );
}

/** Placeholder cards while a card grid loads. */
export function CardGridSkeleton({ count = 6, ratio = '16 / 9' }) {
  return (
    <div className="card-grid" role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="entity-card">
          <div className="card-cover skeleton" style={{ aspectRatio: ratio }} />
          <div className="entity-card-body">
            <span className="skeleton skeleton-line" style={{ width: '70%' }} />
            <span className="skeleton skeleton-line" style={{ width: '45%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** "Mar" / "14" chip for an event date, overlaid on the cover. */
export function DateChip({ date }) {
  const d = new Date(date);
  return (
    <span className="card-date-chip" aria-hidden="true">
      <span className="card-date-month">{d.toLocaleString(undefined, { month: 'short' })}</span>
      <span className="card-date-day">{d.getDate()}</span>
    </span>
  );
}
