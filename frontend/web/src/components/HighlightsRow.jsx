import React, { useEffect, useState } from 'react';
import { storyApi } from '@instachat/shared';
import StoryViewer from './StoryViewer.jsx';
import HighlightEditor from './HighlightEditor.jsx';

/** Story highlights on a profile; the owner can add, edit and delete. */
export default function HighlightsRow({ userId, isOwn }) {
  const [highlights, setHighlights] = useState([]);
  const [viewing, setViewing] = useState(null); // full highlight with stories
  const [editing, setEditing] = useState(null); // null | 'new' | highlight

  useEffect(() => {
    if (!userId) return;
    storyApi
      .getUserHighlights(userId)
      .then((res) => setHighlights(res.data || []))
      .catch(() => setHighlights([]));
  }, [userId]);

  const open = async (h) => {
    try {
      const res = await storyApi.getHighlight(h._id);
      setViewing(res.data);
    } catch {
      // gone or not visible any more
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete the highlight "${viewing.title}"? The stories stay in your archive.`)) return;
    await storyApi.deleteHighlight(viewing._id);
    setHighlights((prev) => prev.filter((h) => h._id !== viewing._id));
    setViewing(null);
  };

  const saved = (h, deleted) => {
    if (deleted) {
      setHighlights((prev) => prev.filter((x) => x._id !== editing?._id));
      return;
    }
    setHighlights((prev) => {
      const i = prev.findIndex((x) => x._id === h._id);
      if (i === -1) return [...prev, h];
      const next = [...prev];
      next[i] = h;
      return next;
    });
  };

  if (!isOwn && highlights.length === 0) return null;

  return (
    <div className="highlights-row" aria-label="Story highlights">
      {isOwn && (
        <button type="button" className="highlight-item" onClick={() => setEditing('new')}>
          <span className="highlight-cover highlight-new" aria-hidden="true">
            +
          </span>
          <span className="highlight-title">New</span>
        </button>
      )}
      {highlights.map((h) => (
        <button type="button" key={h._id} className="highlight-item" onClick={() => open(h)}>
          <span className="highlight-cover">
            {h.cover?.media?.type === 'video' ? (
              <video src={h.cover.media.url} muted preload="metadata" />
            ) : (
              h.cover && <img src={h.cover.media?.url} alt="" loading="lazy" />
            )}
          </span>
          <span className="highlight-title">{h.title}</span>
        </button>
      ))}

      {viewing && (
        <StoryViewer
          group={{ user: viewing.user, stories: viewing.stories }}
          onClose={() => setViewing(null)}
          headerActions={
            isOwn && (
              <span className="story-header-actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(viewing);
                    setViewing(null);
                  }}
                >
                  Edit
                </button>
                <button type="button" onClick={remove}>
                  Delete
                </button>
              </span>
            )
          }
        />
      )}

      {editing && (
        <HighlightEditor
          highlight={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}
