import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { userApi, reelsApi, postsApi, getOrCreateChat } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import PostMedia from '../components/PostMedia.jsx';
import MediaImage from '../components/MediaImage.jsx';
import EditProfileModal from '../components/EditProfileModal.jsx';
import FollowListModal from '../components/FollowListModal.jsx';
import PostDetailModal from '../components/PostDetailModal.jsx';
import HighlightsRow from '../components/HighlightsRow.jsx';
import {
  SettingsIcon,
  LinkIcon,
  VerifiedBadgeIcon,
  MapPinIcon,
  CalendarIcon,
  UsersIcon,
  PlaySolidIcon,
  RepostIcon,
} from '../components/icons.jsx';
import { formatCount } from '../utils/formatCount.js';
import { getRepostDisplayMedia } from '../utils/repost.js';
import { GridSkeleton } from '../components/Skeleton.jsx';
import EmptyState from '../components/EmptyState.jsx';
import useInfiniteScroll from '../hooks/useInfiniteScroll.js';

/**
 * The profile carries the first page of posts; this adds the rest as the
 * grid scrolls (GET /feed/posts/user/:id?before=...).
 */
function useMorePosts(profile) {
  const [extra, setExtra] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    setExtra([]);
    setError(false);
    setCursor(profile?.postsNextCursor || null);
  }, [profile?._id, profile?.postsNextCursor]);

  const loadMore = useCallback(async () => {
    if (!cursor || loading || !profile?._id) return;
    setLoading(true);
    setError(false);
    try {
      const res = await postsApi.getUserPostsPage(profile._id, { before: cursor });
      setExtra((prev) => {
        const seen = new Set([...(profile.posts || []), ...prev].map((p) => p._id));
        return [...prev, ...(res?.data || []).filter((p) => !seen.has(p._id))];
      });
      setCursor(res?.nextCursor || null);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [cursor, loading, profile]);

  return { posts: [...(profile?.posts || []), ...extra], hasMore: Boolean(cursor), loading, error, loadMore };
}

const TABS = ['Posts', 'Reposts', 'Reels', 'Tagged', 'About'];

function formatJoinDate(dateString) {
  if (!dateString) return '';
  return `Joined ${new Date(dateString).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  })}`;
}

function normalizeUrl(url) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

export default function ProfilePage() {
  const { username } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const currentUser = useSelector((state) => state.auth.user);

  const isOwnProfile = !username || username === currentUser?.username;

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [followListType, setFollowListType] = useState(null);
  const [viewingPostId, setViewingPostId] = useState(null);
  const [activeTab, setActiveTab] = useState('Posts');
  const [isFollowing, setIsFollowing] = useState(false);
  const [isRequested, setIsRequested] = useState(false); // private accounts
  const [reloadKey, setReloadKey] = useState(0);
  const [reels, setReels] = useState([]);
  const [reelsLoading, setReelsLoading] = useState(false);
  const [ownFriends, setOwnFriends] = useState([]);
  const more = useMorePosts(profile);
  const sentinelRef = useInfiniteScroll(more.loadMore, {
    enabled: more.hasMore && !more.loading && !more.error && (activeTab === 'Posts' || activeTab === 'Reposts'),
  });

  useEffect(() => {
    setActiveTab('Posts');
  }, [username]);

  useEffect(() => {
    if (isOwnProfile) {
      setProfile(currentUser);
      return;
    }

    setLoading(true);
    setError('');
    userApi
      .getUserProfile(username)
      .then((res) => setProfile(res?.data))
      .catch((err) => setError(err?.response?.data?.message || 'Failed to load profile'))
      .finally(() => setLoading(false));
  }, [username, isOwnProfile, currentUser, reloadKey]);

  useEffect(() => {
    setIsFollowing(!!profile?.isFollowing);
    setIsRequested(!!profile?.isRequested);
  }, [profile?.isFollowing, profile?.isRequested]);

  // "Friends" preview — for your own profile that's people who follow you
  // back; for someone else's profile it's people you both know (mutuals).
  useEffect(() => {
    if (!isOwnProfile) return;
    userApi
      .getMutualFollowers()
      .then((res) => setOwnFriends(res?.data || []))
      .catch(() => {});
  }, [isOwnProfile]);

  useEffect(() => {
    if (!profile?._id) return;
    setReels([]);
    if (activeTab !== 'Reels') return;

    setReelsLoading(true);
    reelsApi
      .getUserReels(profile._id)
      .then((res) => setReels(res?.data || []))
      .catch(() => {})
      .finally(() => setReelsLoading(false));
  }, [activeTab, profile?._id]);

  const handleMessage = async () => {
    if (!profile?._id) return;
    const result = await dispatch(getOrCreateChat(profile._id));
    if (getOrCreateChat.fulfilled.match(result)) {
      navigate(`/messages/${result.payload._id}`, {
        state: { receiverId: profile._id, username: profile.username },
      });
    }
  };

  const handleFollowToggle = async () => {
    if (!profile?._id) return;

    // Private account I don't follow: send / cancel a follow request.
    if (!isFollowing && profile.isPrivate) {
      setIsRequested((v) => !v);
      try {
        const res = await userApi.toggleFollowUser(profile._id);
        setIsRequested(!!res?.requested);
      } catch {
        setIsRequested((v) => !v);
      }
      return;
    }

    const wasFollowing = isFollowing;
    setIsFollowing((v) => !v);
    try {
      await userApi.toggleFollowUser(profile._id);
      // Unfollowing a private account locks its content again.
      if (wasFollowing && profile.isPrivate) setReloadKey((k) => k + 1);
    } catch {
      setIsFollowing((v) => !v);
    }
  };

  if (loading) {
    return (
      <div className="profile-layout" role="status" aria-label="Loading profile">
        <div className="profile-main">
          <div className="profile-banner" />
          <GridSkeleton count={9} label="Loading posts" />
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load this profile"
        body={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        action={{ to: '/search', label: 'Search for people' }}
      />
    );
  }
  if (!profile) return null;

  const friendsPreview = isOwnProfile ? ownFriends : profile.mutualPreview || [];
  const ownPosts = more.posts.filter((post) => !post.repostOf);
  const reposts = more.posts.filter((post) => post.repostOf);
  const photos = ownPosts.slice(0, 6);
  const hasAboutInfo = profile.location || profile.website || profile.createdAt;

  return (
    <div className="profile-layout">
      <div className="profile-main">
        <div className="profile-banner">
          {isOwnProfile && (
            <button
              className="profile-banner-settings"
              onClick={() => navigate('/settings')}
              aria-label="Settings"
            >
              <SettingsIcon />
            </button>
          )}
        </div>

        <div className="profile-header">
          <div className="profile-avatar-wrap">
            <Avatar src={profile.profilePicture} username={profile.username} size={110} />
          </div>

          <div className="profile-header-info">
            <div className="profile-name-row">
              <div className="profile-name-block">
                <h1 className="profile-display-name">
                  {profile.name || profile.username}
                  {profile.isVerified && <VerifiedBadgeIcon />}
                </h1>
                <span className="profile-handle">@{profile.username}</span>
              </div>

              <div className="profile-actions">
                {isOwnProfile ? (
                  <>
                    <button className="follow-button" onClick={() => setEditing(true)}>
                      Edit profile
                    </button>
                    <button className="follow-button secondary" onClick={() => navigate('/insights')}>
                      Insights
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className={`follow-button ${isFollowing || isRequested ? 'following' : ''}`}
                      onClick={handleFollowToggle}
                    >
                      {isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}
                    </button>
                    <button className="follow-button secondary" onClick={handleMessage}>
                      Message
                    </button>
                  </>
                )}
              </div>
            </div>

            {profile.bio && <div className="profile-bio">{profile.bio}</div>}

            <div className="profile-stats">
              <div className="profile-stat">
                <strong>{profile.postsCount ?? profile.posts?.length ?? 0}</strong>
                <span>Posts</span>
              </div>
              <button
                type="button"
                className="profile-stat profile-stat-btn"
                disabled={profile.isLocked}
                onClick={() => setFollowListType('followers')}
              >
                <strong>{formatCount(profile.followersCount ?? 0)}</strong>
                <span>Followers</span>
              </button>
              <button
                type="button"
                className="profile-stat profile-stat-btn"
                disabled={profile.isLocked}
                onClick={() => setFollowListType('following')}
              >
                <strong>{formatCount(profile.followingCount ?? 0)}</strong>
                <span>Following</span>
              </button>
            </div>
          </div>
        </div>

        {!profile.isLocked && profile._id && (
          <HighlightsRow key={profile._id} userId={profile._id} isOwn={isOwnProfile} />
        )}
        {isOwnProfile && (
          <div className="profile-archive-link">
            <Link to="/archive">Story archive</Link>
          </div>
        )}

        {profile.isLocked ? (
          <div className="centered-message">
            <strong>🔒 This account is private</strong>
            <div>Follow this account to see their photos and videos.</div>
          </div>
        ) : (
        <>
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
            {ownPosts.map((post) => (
              <button
                key={post._id}
                type="button"
                className="profile-grid-item"
                onClick={() => setViewingPostId(post._id)}
              >
                <PostMedia media={post.media} size="grid" />
              </button>
            ))}
          </div>
        )}
        {activeTab === 'Posts' && ownPosts.length === 0 && !more.hasMore && (
          isOwnProfile ? (
            <EmptyState title="Share your first post" body="Photos and videos you share will appear on your profile." action={{ to: '/create', label: 'Create a post' }} />
          ) : (
            <EmptyState title="No posts yet" />
          )
        )}

        {activeTab === 'Reposts' && (
          <div className="profile-grid">
            {reposts.map((post) => (
              <button
                key={post._id}
                type="button"
                className="profile-grid-item"
                onClick={() => setViewingPostId(post._id)}
              >
                <span className="profile-grid-repost-badge">
                  <RepostIcon />
                </span>
                <PostMedia media={getRepostDisplayMedia(post)} size="grid" />
              </button>
            ))}
          </div>
        )}
        {activeTab === 'Reposts' && reposts.length === 0 && !more.hasMore && <EmptyState title="No reposts yet" />}
        {(activeTab === 'Posts' || activeTab === 'Reposts') && (
          <>
            <div ref={sentinelRef} aria-hidden="true" />
            {more.loading && <GridSkeleton count={3} label="Loading more posts" />}
            {more.error && <EmptyState tone="error" title="Couldn't load more posts" onRetry={more.loadMore} />}
          </>
        )}

        {activeTab === 'Reels' && (
          <div className="profile-grid">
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
                  {reel.isRepost && (
                    <span className="profile-grid-repost-badge">
                      <RepostIcon />
                    </span>
                  )}
                  <span className="profile-reel-badge">
                    <PlaySolidIcon />
                  </span>
                </button>
              ))}
          </div>
        )}
        {activeTab === 'Reels' && reelsLoading && <GridSkeleton count={6} label="Loading reels" />}
        {activeTab === 'Reels' && !reelsLoading && reels.length === 0 && (
          isOwnProfile ? (
            <EmptyState title="No reels yet" body="Short videos you share will appear here." action={{ to: '/create', label: 'Create a reel' }} />
          ) : (
            <EmptyState title="No reels yet" />
          )
        )}

        {activeTab === 'Tagged' && <EmptyState title="No tagged posts yet" body="Posts that mention this account will show up here." />}

        {activeTab === 'About' && (
          <div className="profile-about-tab">
            {hasAboutInfo ? (
              <>
                {profile.location && (
                  <div className="profile-about-row">
                    <MapPinIcon /> {profile.location}
                  </div>
                )}
                {profile.website && (
                  <div className="profile-about-row">
                    <LinkIcon />
                    <a href={normalizeUrl(profile.website)} target="_blank" rel="noreferrer">
                      {profile.website}
                    </a>
                  </div>
                )}
                {profile.createdAt && (
                  <div className="profile-about-row">
                    <CalendarIcon /> {formatJoinDate(profile.createdAt)}
                  </div>
                )}
              </>
            ) : (
              <div className="centered-message">Nothing to show here yet.</div>
            )}
          </div>
        )}
        </>
        )}
      </div>

      <aside className="profile-side">
        <div className="right-panel-section">
          <div className="right-panel-section-header">
            <span>About</span>
          </div>
          {hasAboutInfo || profile.mutualCount > 0 ? (
            <div className="profile-about-list">
              {profile.location && (
                <div className="profile-about-row">
                  <MapPinIcon /> {profile.location}
                </div>
              )}
              {profile.website && (
                <div className="profile-about-row">
                  <LinkIcon />
                  <a href={normalizeUrl(profile.website)} target="_blank" rel="noreferrer">
                    {profile.website}
                  </a>
                </div>
              )}
              {profile.createdAt && (
                <div className="profile-about-row">
                  <CalendarIcon /> {formatJoinDate(profile.createdAt)}
                </div>
              )}
              {!isOwnProfile && profile.mutualCount > 0 && (
                <div className="profile-about-row">
                  <UsersIcon /> {profile.mutualCount} mutual connection
                  {profile.mutualCount === 1 ? '' : 's'}
                </div>
              )}
            </div>
          ) : (
            <div className="post-time">No details added yet.</div>
          )}
        </div>

        <div className="right-panel-section">
          <div className="right-panel-section-header">
            <span>Photos</span>
            {photos.length > 0 && (
              <button className="see-all-btn" onClick={() => setActiveTab('Posts')}>
                See all
              </button>
            )}
          </div>
          {photos.length === 0 ? (
            <div className="post-time">No photos yet.</div>
          ) : (
            <div className="profile-photos-grid">
              {photos.map((post) => (
                <button
                  key={post._id}
                  type="button"
                  className="profile-photo-thumb"
                  onClick={() => setViewingPostId(post._id)}
                >
                  <MediaImage media={post.media} size="thumb" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="right-panel-section">
          <div className="right-panel-section-header">
            <span>Friends</span>
            <Link to="/friends">See all</Link>
          </div>
          {friendsPreview.length === 0 ? (
            <div className="post-time">No friends to show yet.</div>
          ) : (
            <div className="profile-friends-grid">
              {friendsPreview.slice(0, 6).map((f) => (
                <Link key={f._id} to={`/profile/${f.username}`} className="profile-friend">
                  <Avatar src={f.profilePicture} username={f.username} size={48} />
                  <span>{f.username}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </aside>

      {editing && (
        <EditProfileModal profile={profile} onClose={() => setEditing(false)} />
      )}

      {followListType && (
        <FollowListModal
          userId={profile._id}
          type={followListType}
          title={followListType === 'followers' ? 'Followers' : 'Following'}
          onClose={() => setFollowListType(null)}
        />
      )}

      {viewingPostId && (
        <PostDetailModal postId={viewingPostId} onClose={() => setViewingPostId(null)} />
      )}
    </div>
  );
}
