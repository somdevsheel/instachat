import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Empty or failed list: a title, an optional line of help, and one
 * next step: a link (action.to), a button (action.onClick), or
 * "Try again" for errors (onRetry).
 */
export default function EmptyState({ icon, title, body, action, onRetry, tone = 'empty' }) {
  return (
    <div className={`empty-panel ${tone === 'error' ? 'empty-panel-error' : ''}`} role={tone === 'error' ? 'alert' : undefined}>
      {icon && <div className="empty-panel-icon" aria-hidden="true">{icon}</div>}
      <p className="empty-panel-title">{title}</p>
      {body && <p className="empty-panel-body">{body}</p>}
      <div className="empty-panel-actions">
        {onRetry && (
          <button type="button" className="follow-button" onClick={onRetry}>
            Try again
          </button>
        )}
        {action?.to && (
          <Link to={action.to} className={`follow-button ${onRetry ? 'secondary' : ''}`}>
            {action.label}
          </Link>
        )}
        {action?.onClick && (
          <button type="button" className={`follow-button ${onRetry ? 'secondary' : ''}`} onClick={action.onClick}>
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}
