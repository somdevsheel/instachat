import React from 'react';

/** Small segmented tabs: options = [{ value, label }]. */
export default function Tabs({ options, value, onChange, label }) {
  return (
    <div className="community-tabs" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          className={`profile-tab ${value === o.value ? 'active' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
