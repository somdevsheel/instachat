import React from 'react';
import { useNavigate } from 'react-router-dom';
import { userApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { ListSkeleton } from '../components/Skeleton.jsx';
import { UsersIcon } from '../components/icons.jsx';
import useLoad from '../hooks/useLoad.js';

export default function FriendsPage() {
  const navigate = useNavigate();
  const { data: friends, loading, error, reload } = useLoad(() => userApi.getMutualFollowers());

  return (
    <div className="search-page">
      <h2 className="page-title page-title--flush">Friends</h2>
      <p className="post-time" style={{ marginBottom: 16 }}>
        People you follow who follow you back.
      </p>

      {loading && <ListSkeleton />}
      {!loading && error && <EmptyState tone="error" title="Couldn't load your friends" body={error} onRetry={reload} />}
      {!loading && !error && friends.length === 0 && (
        <EmptyState
          icon={<UsersIcon />}
          title="No mutual friends yet"
          body="People you follow who follow you back will show up here."
          action={{ to: '/search', label: 'Find people' }}
        />
      )}

      <ul className="search-results">
        {friends.map((f) => (
          <li key={f._id} className="search-result">
            <button className="search-result-user" onClick={() => navigate(`/profile/${f.username}`)}>
              <Avatar src={f.profilePicture} username={f.username} size={44} />
              <div>
                <div className="post-username">{f.username}</div>
                <div className="post-time">{f.online ? 'Active now' : 'Offline'}</div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
