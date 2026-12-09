import React, { useState } from 'react';
import { track } from '@instachat/shared';
import { copyText } from '../utils/links.js';

/** "Copy link" that says "Link copied" for a moment. */
export default function CopyLinkButton({ url, className = 'follow-button secondary', label = 'Copy link' }) {
  const [state, setState] = useState('idle');
  const copy = async () => {
    const ok = await copyText(url);
    if (ok) track('link_copied');
    setState(ok ? 'copied' : 'failed');
    setTimeout(() => setState('idle'), 2000);
  };
  return (
    <button type="button" className={className} onClick={copy} aria-live="polite">
      {state === 'copied' ? 'Link copied' : state === 'failed' ? "Couldn't copy" : label}
    </button>
  );
}
