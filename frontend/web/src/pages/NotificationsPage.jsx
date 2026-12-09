import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  notificationApi,
  userApi,
  setNotifications,
  markAsRead,
  markAllAsRead,
  setUnreadCount,
  storyApi,
  notificationText,
  notificationIds,
  notificationActors,
} from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import StoryViewer from '../components/StoryViewer.jsx';
import { timeAgo } from '../utils/timeAgo.js';
import { ListSkeleton } from '../components/Skeleton.jsx';
import EmptyState from '../components/EmptyState.jsx';
import MediaImage from '../components/MediaImage.jsx';
import { BellIcon } from '../components/icons.jsx';
import useInfiniteScroll from '../hooks/useInfiniteScroll.js';

const PAGE_SIZE = 20;

/** One avatar, or two overlapping for a grouped item. */
function ActorAvatars({ n }) {
  const actors = notificationActors(n);
  if (actors.length < 2) {
    return <Avatar src={actors[0]?.profilePicture} username={actors[0]?.username} size={44} />;
  }
  return (
    <span className="group-avatar" style={{ width: 44, height: 44 }}>
      <Avatar src={actors[0].profilePicture} username={actors[0].username} size={32} />
      <Avatar src={actors[1].profilePicture} username={actors[1].username} size={32} />
    </span>
  );
}

export default function NotificationsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { notifications } = useSelector((state) => state.notifications);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Pending follow requests to my (private) account.
  const [requests, setRequests] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [story, setStory] = useState(null);
  const [notice, setNotice] = useState('');

  const loadFirst = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    notificationApi
      .getNotifications(1, PAGE_SIZE)
      .then((res) => {
        const rows = res?.data || [];
        dispatch(setNotifications(rows));
        setPage(1);
        setHasMore(rows.length >= PAGE_SIZE);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [dispatch]);

  // Older notifications as the list scrolls (page-numbered API).
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await notificationApi.getNotifications(page + 1, PAGE_SIZE);
      const rows = res?.data || [];
      const seen = new Set(notifications.map((n) => n._id));
      dispatch(setNotifications([...notifications, ...rows.filter((n) => !seen.has(n._id))]));
      setPage(page + 1);
      setHasMore(rows.length >= PAGE_SIZE);
    } catch {
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  }, [dispatch, hasMore, loadingMore, notifications, page]);

  const sentinelRef = useInfiniteScroll(loadMore, { enabled: hasMore && !loadingMore && !loading });

  useEffect(() => {
    loadFirst();
    userApi
      .getFollowRequests()
      .then((res) => setRequests(res?.data || []))
      .catch(() => {});
  }, [loadFirst]);

  const respond = async (userId, action) => {
    setBusyId(userId);
    try {
      await userApi.respondToFollowRequest(userId, action);
      setRequests((prev) => prev.filter((r) => r._id !== userId));
    } catch {
      // leave the row so the user can retry
    } finally {
      setBusyId(null);
    }
  };

  const handleClick = async (n) => {
    if (!n.read) {
      dispatch(markAsRead(n._id));
      try {
        const ids = notificationIds(n);
        if (ids.length > 1) await notificationApi.markNotificationsAsRead(ids);
        else await notificationApi.markNotificationAsRead(n._id);
        const res = await notificationApi.getUnreadCount();
        dispatch(setUnreadCount(res?.data?.count ?? 0));
      } catch {
        // redux state already reflects "read" optimistically; the count
        // will self-correct next time it's fetched (e.g. AppLayout mount)
      }
    }

    setNotice('');
    if (n.type === 'follow' || n.type === 'follow_request') {
      navigate(`/profile/${n.sender?.username}`);
    } else if (n.type === 'story_mention' && n.story) {
      try {
        const res = await storyApi.getStory(n.story?._id || n.story);
        setStory(res.data);
      } catch {
        setNotice('That story is no longer available.');
      }
    } else if (n.event) {
      navigate(`/events/${n.event?._id || n.event}`);
    } else if (n.group) {
      navigate(`/groups/${n.group?._id || n.group}`);
    } else if (n.post?._id || n.post) {
      navigate(`/p/${n.post?._id || n.post}`);
    } else if (n.sender?.username) {
      navigate(`/profile/${n.sender.username}`);
    }
  };

  const handleMarkAllRead = async () => {
    dispatch(markAllAsRead());
    await notificationApi.markAllNotificationsAsRead().catch(() => {});
    dispatch(setUnreadCount(0));
  };

  return (
    <div className="notifications-page">
      <div className="page-header-row">
        <h2 className="page-title page-title--flush">Notifications</h2>
        <span className="page-header-actions">
          {notifications.length > 0 && (
            <button className="comments-toggle" onClick={handleMarkAllRead}>
              Mark all as read
            </button>
          )}
          <Link className="comments-toggle" to="/settings" state={{ tab: 'Notifications' }}>
            Settings
          </Link>
        </span>
      </div>
      {notice && <div className="form-error" role="status">{notice}</div>}

      {requests.length > 0 && (
        <section className="follow-requests">
          <h3 className="right-panel-section-header">Follow requests</h3>
          <ul className="notification-list">
            {requests.map((r) => (
              <li key={r._id} className="notification-item">
                <Avatar src={r.profilePicture} username={r.username} size={44} />
                <div className="notification-body">
                  <button
                    type="button"
                    className="post-username comments-toggle"
                    onClick={() => navigate(`/profile/${r.username}`)}
                  >
                    {r.username}
                  </button>
                  {r.name && <div className="post-time">{r.name}</div>}
                </div>
                <button
                  className="follow-button"
                  disabled={busyId === r._id}
                  onClick={() => respond(r._id, 'accept')}
                >
                  Confirm
                </button>
                <button
                  className="follow-button secondary"
                  disabled={busyId === r._id}
                  onClick={() => respond(r._id, 'decline')}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {loading && notifications.length === 0 && <ListSkeleton rows={8} label="Loading notifications" />}
      {!loading && loadError && notifications.length === 0 && (
        <EmptyState tone="error" title="Couldn't load notifications" body="Check your connection and try again." onRetry={loadFirst} />
      )}
      {!loading && !loadError && notifications.length === 0 && (
        <EmptyState
          icon={<BellIcon />}
          title="No notifications yet"
          body="When people like, comment on or follow you, you'll see it here."
          action={{ to: '/explore', label: 'Find people to follow' }}
        />
      )}

      <ul className="notification-list">
        {notifications.map((n) => {
          const { who, what } = notificationText(n);
          return (
          <li key={n._id}>
            <button
              className={`notification-item ${n.read ? '' : 'unread'}`}
              onClick={() => handleClick(n)}
            >
              <ActorAvatars n={n} />
              <div className="notification-body">
                <span className="post-username">{who}</span> {what}
                <div className="post-time">{timeAgo(n.createdAt)}</div>
              </div>
              {n.post?.media && (
                <MediaImage media={n.post.media} size="thumb" className="notification-thumb" width={44} height={44} />
              )}
              {!n.read && <span className="notification-dot" aria-label="Unread" />}
            </button>
          </li>
          );
        })}
      </ul>
      <div ref={sentinelRef} aria-hidden="true" />
      {loadingMore && <ListSkeleton rows={3} label="Loading more notifications" />}

      {story && (
        <StoryViewer group={{ user: story.user, stories: [story] }} onClose={() => setStory(null)} />
      )}
    </div>
  );
}
