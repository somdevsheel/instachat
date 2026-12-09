import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { reelsApi } from '@instachat/shared';
import ReelSlide from '../components/ReelSlide.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { failureState } from '../utils/loadState.js';

/** /reel/:reelId — one reel, for shared links. */
export default function ReelPage() {
  const { reelId } = useParams();
  const [reel, setReel] = useState(null);
  const [state, setState] = useState('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState('loading');
    reelsApi
      .getReelById(reelId)
      .then((res) => {
        if (!alive) return;
        if (res?.data?._id) {
          setReel(res.data);
          setState('ready');
        } else {
          setState('missing');
        }
      })
      .catch((err) => alive && setState(failureState(err)));
    return () => {
      alive = false;
    };
  }, [reelId, attempt]);

  if (state === 'loading') return <div className="centered-message">Loading…</div>;
  if (state === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load this reel"
        body="Check your connection and try again."
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  if (state === 'missing') {
    return (
      <div className="empty-state" role="status">
        <h2 className="page-title">This reel isn't available</h2>
        <p>The link may be broken, or the reel may have been removed or made private.</p>
        <Link to="/reels" className="follow-button">Watch more reels</Link>
      </div>
    );
  }
  return (
    <div className="reels-viewer-page">
      <div className="reels-viewer">
        <ReelSlide reel={reel} />
      </div>
    </div>
  );
}
