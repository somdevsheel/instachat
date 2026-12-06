import React, { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchFeed, fetchMoreFeed } from '@instachat/shared';
import PostCard from '../components/PostCard.jsx';
import StoriesBar from '../components/StoriesBar.jsx';
import PostComposer from '../components/PostComposer.jsx';
import ReelsCarousel from '../components/ReelsCarousel.jsx';

export default function HomePage() {
  const dispatch = useDispatch();
  const { posts, loading, loadingMore, hasMore, error, loadMoreError } = useSelector(
    (state) => state.feed
  );
  const sentinelRef = useRef(null);

  useEffect(() => {
    dispatch(fetchFeed());
  }, [dispatch]);

  // Load the next page when the bottom of the list comes into view.
  // fetchMoreFeed no-ops while a request is in flight or at the end.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) dispatch(fetchMoreFeed());
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [dispatch, hasMore, posts.length]);

  return (
    <div className="feed">
      <StoriesBar />
      <PostComposer />
      <ReelsCarousel />

      {loading && posts.length === 0 && (
        <div className="centered-message">Loading feed…</div>
      )}
      {error && <div className="centered-message">{error}</div>}
      {!loading && !error && posts.length === 0 && (
        <div className="centered-message">No posts yet.</div>
      )}

      {posts.map((post) => (
        <PostCard key={post._id} post={post} />
      ))}

      <div ref={sentinelRef} aria-hidden="true" />

      {loadingMore && <div className="centered-message">Loading more…</div>}
      {loadMoreError && (
        <div className="centered-message">
          {loadMoreError}{' '}
          <button type="button" className="link-button" onClick={() => dispatch(fetchMoreFeed())}>
            Retry
          </button>
        </div>
      )}
      {!hasMore && posts.length > 0 && !loading && (
        <div className="centered-message">You're all caught up.</div>
      )}
    </div>
  );
}
