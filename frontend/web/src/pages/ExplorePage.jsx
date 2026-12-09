import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { postsApi, reelsApi } from '@instachat/shared';
import PostMedia from '../components/PostMedia.jsx';
import PostDetailModal from '../components/PostDetailModal.jsx';
import { PlaySolidIcon } from '../components/icons.jsx';
import { GridSkeleton } from '../components/Skeleton.jsx';
import EmptyState from '../components/EmptyState.jsx';
import useInfiniteScroll from '../hooks/useInfiniteScroll.js';

const TABS = ['Posts', 'Reels'];

/**
 * A ranked, paged list (GET /feed/explore or /reels/explore). Each tab keeps
 * its own list, so switching back doesn't reload.
 */
function useRankedList(fetchPage) {
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(
    async (before = null) => {
      setLoading(true);
      setError(false);
      try {
        const res = await fetchPage({ before, limit: 30 });
        setItems((prev) => {
          const base = before ? prev : [];
          const seen = new Set(base.map((x) => x._id));
          return [...base, ...(res?.data || []).filter((x) => !seen.has(x._id))];
        });
        setNextCursor(res?.nextCursor || null);
      } catch {
        setError(true);
      } finally {
        setLoading(false);
        setLoaded(true);
      }
    },
    [fetchPage]
  );

  return { items, nextCursor, loading, loaded, error, load };
}

const fetchPosts = (opts) => postsApi.getExplore(opts);
const fetchReels = (opts) => reelsApi.getExploreReels(opts);

export default function ExplorePage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('Posts');
  const [trending, setTrending] = useState([]);
  const [viewingPostId, setViewingPostId] = useState(null);
  const posts = useRankedList(fetchPosts);
  const reels = useRankedList(fetchReels);
  const list = tab === 'Posts' ? posts : reels;

  useEffect(() => {
    postsApi
      .getTrending({ limit: 12 })
      .then((res) => setTrending(res?.data || []))
      .catch(() => setTrending([]));
  }, []);

  // Load a tab the first time it's shown.
  useEffect(() => {
    if (!list.loaded && !list.loading) list.load();
  }, [list]);

  const empty = list.loaded && !list.loading && !list.error && list.items.length === 0;
  const sentinelRef = useInfiniteScroll(() => list.load(list.nextCursor), {
    enabled: Boolean(list.nextCursor) && !list.loading && !list.error,
  });

  return (
    <div className="profile-page">
      <h2 className="page-title page-title--flush" style={{ marginBottom: 12 }}>Explore</h2>

      {trending.length > 0 && (
        <nav className="tag-chips" aria-label="Trending hashtags">
          {trending.map((t) => (
            <Link key={t.tag} to={`/tags/${encodeURIComponent(t.tag)}`} className="tag-chip">
              #{t.tag}
            </Link>
          ))}
        </nav>
      )}

      <div className="profile-tabs" role="tablist">
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            className={`profile-tab ${tab === name ? 'active' : ''}`}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>

      {list.loading && list.items.length === 0 && <GridSkeleton count={12} label={`Loading ${tab.toLowerCase()}`} />}
      {empty && (
        <EmptyState
          title={tab === 'Posts' ? 'Nothing to explore yet' : 'No reels to explore yet'}
          body="New posts from public accounts show up here. Be the first to share something."
          action={{ to: '/create', label: tab === 'Posts' ? 'Create a post' : 'Create a reel' }}
        />
      )}

      <div className="profile-grid">
        {tab === 'Posts' &&
          posts.items
            .filter((p) => p.media)
            .map((post) => (
              <button
                key={post._id}
                type="button"
                className="profile-grid-item"
                onClick={() => setViewingPostId(post._id)}
              >
                <PostMedia media={post.media} caption={post.caption} size="grid" />
              </button>
            ))}
        {tab === 'Reels' &&
          reels.items.map((reel) => (
            <button
              key={reel._id}
              type="button"
              className="profile-grid-item profile-reel-item"
              aria-label={reel.caption ? `Reel: ${reel.caption}` : `Reel by ${reel.user?.username}`}
              onClick={() => navigate('/reels', { state: { openReelId: reel._id } })}
            >
              {reel.thumbnailUrl ? (
                <img className="post-media" src={reel.thumbnailUrl} alt="" loading="lazy" />
              ) : (
                <video className="post-media" src={reel.videoUrl} muted preload="metadata" />
              )}
              <span className="profile-reel-badge">
                <PlaySolidIcon />
              </span>
            </button>
          ))}
      </div>

      <div ref={sentinelRef} aria-hidden="true" />
      {list.loading && list.items.length > 0 && <GridSkeleton count={6} label="Loading more" />}
      {list.error && (
        <EmptyState
          tone="error"
          title="Couldn't load Explore"
          body="Check your connection and try again."
          onRetry={() => list.load(list.items.length ? list.nextCursor : null)}
        />
      )}

      {viewingPostId && (
        <PostDetailModal postId={viewingPostId} onClose={() => setViewingPostId(null)} />
      )}
    </div>
  );
}
