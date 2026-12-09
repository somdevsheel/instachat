import React, { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { storyApi } from '@instachat/shared';
import StoryViewer from '../components/StoryViewer.jsx';

/** Your stories, newest first, including expired ones. */
export default function ArchivePage() {
  const user = useSelector((state) => state.auth.user);
  const [stories, setStories] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewingIndex, setViewingIndex] = useState(null);

  const load = useCallback(async (before) => {
    setLoading(true);
    setError('');
    try {
      const res = await storyApi.getArchive({ before, limit: 30 });
      setStories((prev) => (before ? [...prev, ...res.data] : res.data));
      setCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } catch {
      setError('Could not load your archive.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="archive-page">
      <h2 className="page-title">Story archive</h2>
      <p className="post-time archive-intro">Only you can see your archive. Add stories to highlights from your profile.</p>

      <div className="archive-grid">
        {stories.map((s, i) => (
          <button key={s._id} type="button" className="archive-tile" onClick={() => setViewingIndex(i)}>
            {s.media?.type === 'video' ? (
              <video src={s.media.url} muted preload="metadata" />
            ) : (
              <img src={s.media?.url} alt="" loading="lazy" />
            )}
            <span className="archive-date">
              {new Date(s.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            </span>
          </button>
        ))}
      </div>

      {error && (
        <div className="centered-message">
          {error}{' '}
          <button type="button" className="follow-button secondary" onClick={() => load()}>
            Retry
          </button>
        </div>
      )}
      {!loading && !error && stories.length === 0 && (
        <div className="centered-message">Stories you share will be kept here after they disappear.</div>
      )}
      {hasMore && (
        <div className="centered-message">
          <button type="button" className="follow-button secondary" onClick={() => load(cursor)} disabled={loading}>
            {loading ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}

      {viewingIndex !== null && (
        <StoryViewer
          group={{ user, stories: stories.map((s) => ({ ...s, user })) }}
          initialIndex={viewingIndex}
          onClose={() => setViewingIndex(null)}
        />
      )}
    </div>
  );
}
