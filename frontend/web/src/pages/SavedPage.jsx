import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { postsApi, reelsApi } from '@instachat/shared';
import PostMedia from '../components/PostMedia.jsx';
import PostDetailModal from '../components/PostDetailModal.jsx';
import { RepostIcon, PlaySolidIcon } from '../components/icons.jsx';
import { getRepostDisplayMedia } from '../utils/repost.js';
import EmptyState from '../components/EmptyState.jsx';
import { GridSkeleton } from '../components/Skeleton.jsx';
import { BookmarkIcon } from '../components/icons.jsx';
import useLoad from '../hooks/useLoad.js';

const TABS = ['Posts', 'Reels'];

export default function SavedPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('Posts');

  const [viewingPostId, setViewingPostId] = useState(null);
  const saved = useLoad(() => postsApi.getSavedPosts());
  const savedReels = useLoad(() => reelsApi.getSavedReels());
  const { data: posts, loading: postsLoading } = saved;
  const { data: reels, loading: reelsLoading } = savedReels;

  return (
    <div className="profile-page">
      <h2 className="page-title page-title--flush">Saved</h2>

      <div className="profile-tabs">
        {TABS.map((tab) => (
          <button
            key={tab}
            className={`profile-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'Posts' && (
        <div className="profile-grid">
          {postsLoading && <GridSkeleton />}
          {!postsLoading && saved.error && (
            <EmptyState tone="error" title="Couldn't load saved posts" body={saved.error} onRetry={saved.reload} />
          )}
          {!postsLoading && !saved.error && posts.length === 0 && (
            <EmptyState
              icon={<BookmarkIcon />}
              title="Nothing saved yet"
              body="Tap the bookmark on a post to keep it here. Only you can see what you've saved."
              action={{ to: '/', label: 'Browse your feed' }}
            />
          )}
          {!postsLoading &&
            posts.map((post) => (
              <button
                key={post._id}
                type="button"
                className="profile-grid-item"
                onClick={() => setViewingPostId(post._id)}
              >
                {post.repostOf && (
                  <span className="profile-grid-repost-badge">
                    <RepostIcon />
                  </span>
                )}
                <PostMedia media={getRepostDisplayMedia(post)} caption={post.caption} size="grid" />
              </button>
            ))}
        </div>
      )}

      {activeTab === 'Reels' && (
        <div className="profile-grid">
          {reelsLoading && <GridSkeleton />}
          {!reelsLoading && savedReels.error && (
            <EmptyState tone="error" title="Couldn't load saved reels" body={savedReels.error} onRetry={savedReels.reload} />
          )}
          {!reelsLoading && !savedReels.error && reels.length === 0 && (
            <EmptyState
              icon={<BookmarkIcon />}
              title="No saved reels"
              body="Reels you save will show up here."
              action={{ to: '/reels', label: 'Watch reels' }}
            />
          )}
          {!reelsLoading &&
            reels.map((reel) => (
              <button
                key={reel._id}
                type="button"
                className="profile-grid-item profile-reel-item"
                onClick={() => navigate('/reels', { state: { openReelId: reel._id } })}
              >
                {reel.thumbnailUrl ? (
                  <img className="post-media" src={reel.thumbnailUrl} alt="" loading="lazy" decoding="async" />
                ) : (
                  <video className="post-media" src={reel.videoUrl} muted />
                )}
                <span className="profile-reel-badge">
                  <PlaySolidIcon />
                </span>
              </button>
            ))}
        </div>
      )}

      {viewingPostId && (
        <PostDetailModal postId={viewingPostId} onClose={() => setViewingPostId(null)} />
      )}
    </div>
  );
}
