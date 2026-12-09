import React, { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchFeed, fetchMoreFeed } from '@instachat/shared';
import PostCard from '../components/PostCard.jsx';
import StoriesBar from '../components/StoriesBar.jsx';
import PostComposer from '../components/PostComposer.jsx';
import ReelsCarousel from '../components/ReelsCarousel.jsx';
import { FeedSkeleton } from '../components/Skeleton.jsx';
import EmptyState from '../components/EmptyState.jsx';
import useInfiniteScroll from '../hooks/useInfiniteScroll.js';

export default function HomePage() {
  const dispatch = useDispatch();
  const { posts, loading, loadingMore, hasMore, error, loadMoreError } = useSelector(
    (state) => state.feed
  );

  useEffect(() => {
    dispatch(fetchFeed());
  }, [dispatch]);

  // Load the next page when the bottom of the list comes into view.
  // fetchMoreFeed no-ops while a request is in flight or at the end.
  const sentinelRef = useInfiniteScroll(() => dispatch(fetchMoreFeed()), {
    enabled: hasMore && !loadingMore && !loadMoreError && posts.length > 0,
  });

  return (
    <div className="feed">
      <StoriesBar />
      <PostComposer />
      <ReelsCarousel />

      {loading && posts.length === 0 && <FeedSkeleton count={2} />}
      {error && posts.length === 0 && (
        <EmptyState tone="error" title="Couldn't load your feed" body={error} onRetry={() => dispatch(fetchFeed())} />
      )}
      {!loading && !error && posts.length === 0 && (
        <EmptyState
          title="No posts yet"
          body="Follow people to see their photos and videos here, or share your first post."
          action={{ to: '/explore', label: 'Find people to follow' }}
        />
      )}

      {posts.map((post) => (
        <PostCard key={post._id} post={post} />
      ))}

      <div ref={sentinelRef} aria-hidden="true" />

      {loadingMore && <FeedSkeleton count={1} />}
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
