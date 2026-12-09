import React, { useCallback, useEffect, useState } from 'react';
import { storyApi } from '@instachat/shared';
import Modal from './Modal.jsx';

/**
 * Create a highlight, or edit one (`highlight` with its stories): a
 * title and a pick of stories from your archive.
 */
export default function HighlightEditor({ highlight = null, onClose, onSaved }) {
  const [title, setTitle] = useState(highlight?.title || '');
  const [archive, setArchive] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState(() => new Set((highlight?.stories || []).map((s) => s._id)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (before) => {
    setLoading(true);
    try {
      const res = await storyApi.getArchive({ before, limit: 30 });
      setArchive((prev) => (before ? [...prev, ...res.data] : res.data));
      setCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } catch {
      setError('Could not load your archive');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      let res;
      if (highlight) {
        const before = new Set(highlight.stories.map((s) => s._id));
        res = await storyApi.updateHighlight(highlight._id, {
          title: title.trim(),
          addStoryIds: [...picked].filter((id) => !before.has(id)),
          removeStoryIds: [...before].filter((id) => !picked.has(id)),
        });
      } else {
        res = await storyApi.createHighlight({ title: title.trim(), storyIds: [...picked] });
      }
      onSaved?.(res.data, res.deleted);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not save the highlight');
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} className="highlight-editor" labelledBy="highlight-editor-title">
      <h2 id="highlight-editor-title" className="modal-title">
        {highlight ? 'Edit highlight' : 'New highlight'}
      </h2>
      <label className="form-label" htmlFor="highlight-title">
        Title
      </label>
      <input
        id="highlight-title"
        className="form-input"
        value={title}
        maxLength={30}
        onChange={(e) => setTitle(e.target.value)}
        autoFocus
      />
      <div className="form-label">Stories ({picked.size} selected)</div>
      <div className="archive-grid compact">
        {archive.map((s) => (
          <button
            key={s._id}
            type="button"
            className={`archive-tile ${picked.has(s._id) ? 'selected' : ''}`}
            onClick={() => toggle(s._id)}
            aria-pressed={picked.has(s._id)}
            aria-label={`Story from ${new Date(s.createdAt).toLocaleDateString()}`}
          >
            {s.media?.type === 'video' ? (
              <video src={s.media.url} muted preload="metadata" />
            ) : (
              <img src={s.media?.url} alt="" loading="lazy" />
            )}
            {picked.has(s._id) && <span className="archive-check">✓</span>}
          </button>
        ))}
      </div>
      {!loading && archive.length === 0 && <div className="post-time">You haven't posted any stories yet.</div>}
      {hasMore && (
        <button type="button" className="follow-button secondary" onClick={() => load(cursor)} disabled={loading}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
      {error && <div className="form-error">{error}</div>}
      <div className="modal-actions">
        <button type="button" className="modal-cancel" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className="follow-button"
          onClick={save}
          disabled={!title.trim() || (!highlight && picked.size === 0) || saving}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}
