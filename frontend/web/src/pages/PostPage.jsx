import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { postsApi } from '@instachat/shared';
import PostCard from '../components/PostCard.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { failureState } from '../utils/loadState.js';

/** /p/:postId — one post, for shared links and notifications. */
export default function PostPage() {
  const { postId } = useParams();
  const [post, setPost] = useState(null);
  const [state, setState] = useState('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState('loading');
    postsApi
      .getPostById(postId)
      .then((res) => {
        if (!alive) return;
        const data = res?.data?.post || res?.data;
        if (data?._id) {
          setPost(data);
          setState('ready');
        } else {
          setState('missing');
        }
      })
      .catch((err) => alive && setState(failureState(err)));
    return () => {
      alive = false;
    };
  }, [postId, attempt]);

  if (state === 'loading') return <div className="centered-message">Loading…</div>;
  if (state === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load this post"
        body="Check your connection and try again."
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  if (state === 'missing') {
    return (
      <div className="empty-state" role="status">
        <h2 className="page-title">This post isn't available</h2>
        <p>The link may be broken, or the post may have been removed or made private.</p>
        <Link to="/" className="follow-button">Back to your feed</Link>
      </div>
    );
  }
  return (
    <div className="single-post-page">
      <PostCard key={post._id} post={post} />
    </div>
  );
}
