import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { postsApi } from '@instachat/shared';
import PostMedia from '../components/PostMedia.jsx';
import PostDetailModal from '../components/PostDetailModal.jsx';
import { formatCount } from '../utils/formatCount.js';

// /tags/:tag: posts with a hashtag, newest first.
export default function TagPage() {
  const { tag } = useParams();
  const [posts, setPosts] = useState([]);
  const [postsCount, setPostsCount] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [viewingPostId, setViewingPostId] = useState(null);

  const load = useCallback(
    async (before = null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await postsApi.getTagPosts(tag, { before, limit: 30 });
        setPosts((prev) => {
          const base = before ? prev : [];
          const seen = new Set(base.map((p) => p._id));
          return [...base, ...(res?.data || []).filter((p) => !seen.has(p._id))];
        });
        if (res?.postsCount !== undefined) setPostsCount(res.postsCount);
        setNextCursor(res?.nextCursor || null);
      } catch (err) {
        setError(err?.response?.status === 400 ? 'invalid' : 'failed');
      } finally {
        setLoading(false);
      }
    },
    [tag]
  );

  useEffect(() => {
    setPosts([]);
    setPostsCount(null);
    load();
  }, [load]);

  return (
    <div className="profile-page">
      <h2 className="page-title page-title--flush" style={{ marginBottom: 4 }}>
        #{tag}
      </h2>
      {postsCount !== null && (
        <div className="post-time" style={{ marginBottom: 16 }}>
          {formatCount(postsCount)} {postsCount === 1 ? 'post' : 'posts'}
        </div>
      )}

      {loading && posts.length === 0 && <div className="centered-message">Loading…</div>}
      {error === 'invalid' && <div className="centered-message">That isn&apos;t a valid hashtag.</div>}
      {!loading && !error && posts.length === 0 && (
        <div className="centered-message">No posts with #{tag} yet.</div>
      )}

      <div className="profile-grid">
        {posts.map((post) => (
          <button
            key={post._id}
            type="button"
            className="profile-grid-item"
            onClick={() => setViewingPostId(post._id)}
          >
            {post.media ? (
              <PostMedia media={post.media} caption={post.caption} />
            ) : (
              <div className="grid-text-tile">{post.caption}</div>
            )}
          </button>
        ))}
      </div>

      {error === 'failed' && (
        <div className="centered-message">
          Couldn&apos;t load these posts.{' '}
          <button type="button" className="link-button" onClick={() => load(posts.length ? nextCursor : null)}>
            Try again
          </button>
        </div>
      )}
      {!error && nextCursor && (
        <div className="centered-message">
          <button type="button" className="link-button" disabled={loading} onClick={() => load(nextCursor)}>
            {loading ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}

      {viewingPostId && (
        <PostDetailModal postId={viewingPostId} onClose={() => setViewingPostId(null)} />
      )}
    </div>
  );
}
