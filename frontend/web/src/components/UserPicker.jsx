import React, { useEffect, useRef, useState } from 'react';
import { userApi } from '@instachat/shared';
import Avatar from './Avatar.jsx';
import { XIcon } from './icons.jsx';

/**
 * Pick people (for a new group or to add to one). Shows mutual
 * followers until you type, then search results. `exclude` hides ids
 * (e.g. people already in the group).
 */
export default function UserPicker({ selected, onChange, exclude = [], myId }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const debounceRef = useRef(null);

  useEffect(() => {
    userApi
      .getMutualFollowers()
      .then((res) => setSuggestions(res?.data || []))
      .catch(() => setSuggestions([]));
  }, []);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    const q = query.trim();
    if (!q) {
      setResults([]);
      return undefined;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await userApi.searchUsers(encodeURIComponent(q));
        setResults(res?.data || []);
      } catch {
        setResults([]);
      }
    }, 250);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  const hidden = new Set([...exclude.map(String), String(myId)]);
  const isSelected = (u) => selected.some((s) => s._id === u._id);
  const list = (query.trim() ? results : suggestions).filter((u) => !hidden.has(String(u._id)));

  const toggle = (u) =>
    onChange(isSelected(u) ? selected.filter((s) => s._id !== u._id) : [...selected, u]);

  return (
    <div className="user-picker">
      {selected.length > 0 && (
        <div className="user-picker-chips">
          {selected.map((u) => (
            <span key={u._id} className="user-picker-chip">
              {u.username}
              <button type="button" onClick={() => toggle(u)} aria-label={`Remove ${u.username}`}>
                <XIcon size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        className="form-input"
        type="search"
        placeholder="Search people…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search people"
      />
      <div className="user-picker-list">
        {!query.trim() && list.length > 0 && <div className="form-label">Suggested</div>}
        {list.map((u) => (
          <button
            type="button"
            key={u._id}
            className={`user-picker-row ${isSelected(u) ? 'selected' : ''}`}
            onClick={() => toggle(u)}
            aria-pressed={isSelected(u)}
          >
            <Avatar src={u.profilePicture} username={u.username} size={32} />
            <span className="user-picker-name">{u.username}</span>
            <span className="user-picker-check">{isSelected(u) ? '✓' : ''}</span>
          </button>
        ))}
        {query.trim() && list.length === 0 && <div className="post-time">No one found</div>}
      </div>
    </div>
  );
}
