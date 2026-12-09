import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { userApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import { SearchIcon } from '../components/icons.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { ListSkeleton } from '../components/Skeleton.jsx';

export default function SearchPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState(location.state?.query || '');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runSearch = async (q) => {
    if (!q) return;
    setLoading(true);
    setError('');
    try {
      const res = await userApi.searchUsers(q);
      setResults(res?.data || res?.users || []);
    } catch (err) {
      setError(err?.response?.data?.message || 'Search failed');
    } finally {
      setLoading(false);
    }
  };

  // Live search as you type, debounced so we're not firing a request on
  // every keystroke — only once typing pauses for a moment. Also covers
  // the initial query passed in via navigation (e.g. from the top bar).
  useEffect(() => {
    const trimmed = query.trim();

    if (!trimmed) {
      setResults([]);
      setError('');
      return;
    }

    const timeoutId = setTimeout(() => runSearch(trimmed), 350);
    return () => clearTimeout(timeoutId);
  }, [query]);

  const handleSearch = (e) => {
    e.preventDefault();
    runSearch(query.trim());
  };

  const handleFollow = async (userId) => {
    setResults((prev) =>
      prev.map((u) => (u._id === userId ? { ...u, isFollowing: !u.isFollowing } : u))
    );
    try {
      const res = await userApi.followUser(userId);
      // Private accounts get a follow *request*; trust the server's answer.
      setResults((prev) =>
        prev.map((u) =>
          u._id === userId
            ? { ...u, isFollowing: !!res?.following, isRequested: !!res?.requested }
            : u
        )
      );
    } catch (err) {
      // revert on failure
      setResults((prev) =>
        prev.map((u) => (u._id === userId ? { ...u, isFollowing: !u.isFollowing } : u))
      );
    }
  };

  return (
    <div className="search-page">
      <form className="search-bar" onSubmit={handleSearch}>
        <SearchIcon />
        <input
          type="text"
          placeholder="Search users…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>

      {loading && results.length === 0 && <ListSkeleton rows={4} />}
      {!loading && error && (
        <EmptyState tone="error" title="Search didn't work" body={error} onRetry={() => runSearch(query.trim())} />
      )}
      {!loading && !error && results.length === 0 && query.trim() && (
        <EmptyState title={`No one matches "${query.trim()}"`} body="Check the spelling, or search by name or username." />
      )}
      {!query.trim() && results.length === 0 && (
        <EmptyState icon={<SearchIcon />} title="Search for people" body="Find friends by name or username." />
      )}

      <ul className="search-results">
        {results.map((u) => (
          <li key={u._id} className="search-result">
            <button
              className="search-result-user"
              onClick={() => navigate(`/profile/${u.username}`)}
            >
              <Avatar src={u.profilePicture} username={u.username} size={40} />
              <div>
                <div className="post-username">{u.username}</div>
                {u.name && <div className="post-time">{u.name}</div>}
              </div>
            </button>
            <button
              className={`follow-button ${u.isFollowing || u.isRequested ? 'following' : ''}`}
              onClick={() => handleFollow(u._id)}
            >
              {u.isFollowing ? 'Following' : u.isRequested ? 'Requested' : 'Follow'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
