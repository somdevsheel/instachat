import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { groupApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import GroupFormModal from '../components/community/GroupFormModal.jsx';
import ImagePicker, { uploadPicked } from '../components/community/ImagePicker.jsx';
import { timeAgo } from '../utils/timeAgo.js';
import EmptyState from '../components/EmptyState.jsx';
import { failureState } from '../utils/loadState.js';

function Composer({ groupId, onPosted }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() && !photo.length) return;
    setBusy(true);
    setError('');
    try {
      const [imageKey] = await uploadPicked(photo);
      const res = await groupApi.createGroupPost(groupId, { text: text.trim(), imageKey });
      onPosted(res.data);
      setText('');
      setPhoto([]);
    } catch (err) {
      setError(err?.response?.data?.message || "Couldn't post");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="detail-section composer" onSubmit={submit}>
      <label className="sr-only" htmlFor="group-post-text">Write something to the group</label>
      <textarea
        id="group-post-text"
        className="form-input"
        placeholder="Write something to the group…"
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="composer-row">
        <ImagePicker items={photo} onChange={setPhoto} label="Photo" />
        <button type="submit" className="follow-button" disabled={busy || (!text.trim() && !photo.length)}>
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
    </form>
  );
}

export default function GroupDetailPage() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const myId = useSelector((s) => s.auth.user?._id);
  const [group, setGroup] = useState(null);
  const [state, setState] = useState('loading');
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [editing, setEditing] = useState(false);

  const loadGroup = useCallback(async () => {
    try {
      const res = await groupApi.getGroupById(groupId);
      setGroup(res.data);
      setState('ready');
    } catch (err) {
      setState(failureState(err));
    }
  }, [groupId]);

  const loadPosts = useCallback(
    async (before) => {
      setLoadingPosts(true);
      try {
        const res = await groupApi.getGroupPosts(groupId, { before });
        setPosts((prev) => (before ? [...prev, ...(res.data || [])] : res.data || []));
        setCursor(res.hasMore ? res.nextCursor : null);
      } finally {
        setLoadingPosts(false);
      }
    },
    [groupId]
  );

  useEffect(() => {
    setState('loading');
    loadGroup();
    loadPosts();
  }, [loadGroup, loadPosts]);

  if (state === 'loading') return <div className="centered-message">Loading…</div>;
  if (state === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load this group"
        body="Check your connection and try again."
        onRetry={() => {
          setState('loading');
          loadGroup();
          loadPosts();
        }}
      />
    );
  }
  if (state === 'missing') {
    return (
      <div className="empty-state" role="status">
        <h2 className="page-title">This group isn't available</h2>
        <Link to="/groups" className="follow-button">Browse groups</Link>
      </div>
    );
  }

  const toggleMembership = async () => {
    try {
      const res = await groupApi.toggleGroupMembership(group._id);
      setGroup((g) => ({ ...g, ...res.data }));
      loadGroup();
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't update your membership");
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${group.name}" and all its posts? This can't be undone.`)) return;
    try {
      await groupApi.deleteGroup(group._id);
      navigate('/groups', { replace: true });
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't delete the group");
    }
  };

  const removeMember = async (member) => {
    if (!window.confirm(`Remove ${member.username} from the group?`)) return;
    try {
      await groupApi.removeGroupMember(group._id, member._id);
      loadGroup();
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't remove them");
    }
  };

  const deletePost = async (post) => {
    if (!window.confirm('Delete this post?')) return;
    try {
      await groupApi.deleteGroupPost(group._id, post._id);
      setPosts((prev) => prev.filter((p) => p._id !== post._id));
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't delete the post");
    }
  };

  const creatorId = String(group.creator?._id || group.creator);

  return (
    <div className="detail-page">
      {group.coverImage && <img className="detail-cover" src={group.coverImage} alt="" />}
      <div className="detail-header">
        <div>
          <h1 className="detail-title">{group.name}</h1>
          <div className="post-time">
            {group.membersCount} member{group.membersCount === 1 ? '' : 's'} · created by{' '}
            <Link to={`/profile/${group.creator?.username}`}>{group.creator?.username}</Link>
          </div>
        </div>
        <div className="detail-actions">
          {group.isAdmin && (
            <button className="follow-button secondary" onClick={() => setEditing(true)}>Edit</button>
          )}
          {group.isCreator ? (
            <button className="follow-button secondary" onClick={remove}>Delete group</button>
          ) : (
            <button className={`follow-button ${group.isMember ? 'secondary' : ''}`} onClick={toggleMembership}>
              {group.isMember ? 'Leave group' : 'Join group'}
            </button>
          )}
        </div>
      </div>

      {group.description && (
        <section className="detail-section">
          <h3>About</h3>
          <p className="detail-description">{group.description}</p>
        </section>
      )}

      {group.isMember && <Composer groupId={group._id} onPosted={(p) => setPosts((prev) => [p, ...prev])} />}

      <section className="detail-section" aria-label="Posts">
        <h3>Posts</h3>
        {!loadingPosts && posts.length === 0 && (
          <p className="post-time">{group.isMember ? 'No posts yet. Say hello!' : 'No posts yet. Join to post.'}</p>
        )}
        {posts.map((p) => (
          <article key={p._id} className="group-post">
            <div className="group-post-head">
              <Avatar src={p.author?.profilePicture} username={p.author?.username} size={32} />
              <Link className="post-username" to={`/profile/${p.author?.username}`}>{p.author?.username}</Link>
              <span className="post-time">{timeAgo(p.createdAt)}</span>
              {p.canDelete && (
                <button className="comments-toggle" onClick={() => deletePost(p)} aria-label="Delete post">
                  Delete
                </button>
              )}
            </div>
            {p.text && <p className="detail-description">{p.text}</p>}
            {p.image?.url && <img src={p.image.url} alt="" loading="lazy" />}
          </article>
        ))}
        {cursor && (
          <button className="follow-button secondary" disabled={loadingPosts} onClick={() => loadPosts(cursor)}>
            {loadingPosts ? 'Loading…' : 'Load more'}
          </button>
        )}
      </section>

      <section className="detail-section" aria-label="Members">
        <h3>Members</h3>
        {group.members.map((m) => (
          <div key={m._id} className="person-row">
            <Avatar src={m.profilePicture} username={m.username} size={32} />
            <Link className="post-username" to={`/profile/${m.username}`}>{m.username}</Link>
            {String(m._id) === creatorId && <span className="entity-badge">Creator</span>}
            {group.isAdmin && String(m._id) !== creatorId && String(m._id) !== myId && (
              <button className="comments-toggle" onClick={() => removeMember(m)}>Remove</button>
            )}
          </div>
        ))}
      </section>

      {editing && (
        <GroupFormModal group={group} onClose={() => setEditing(false)} onSaved={(g) => setGroup((old) => ({ ...old, ...g }))} />
      )}
    </div>
  );
}
