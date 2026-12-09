import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { storyApi, markStoriesViewed } from '@instachat/shared';
import Avatar from './Avatar.jsx';
import { timeAgo } from '../utils/timeAgo.js';

/**
 * Full-screen story player for a group { user, stories }. Used for the
 * stories tray, highlights and single stories (mentions).
 * `headerActions` adds buttons to the header (e.g. highlight options).
 */
export default function StoryViewer({ group, onClose, initialIndex = 0, headerActions = null }) {
  const dispatch = useDispatch();
  const myId = useSelector((state) => state.auth.user?._id);
  const [index, setIndex] = useState(initialIndex);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [sentNote, setSentNote] = useState('');
  const story = group.stories[index];
  const owner = story?.user?._id ? story.user : group.user;
  const isOwn = String(owner?._id) === String(myId);
  const isActive = story?.isActive ?? (story?.expiresAt ? new Date(story.expiresAt) > new Date() : true);

  useEffect(() => {
    if (!story || isOwn) return;
    storyApi.markStoriesSeen([story._id]).catch(() => {});
    dispatch(markStoriesViewed([story._id]));
  }, [story?._id]);

  useEffect(() => {
    setReply('');
    setSentNote('');
  }, [story?._id]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.target?.tagName === 'INPUT') {
        if (e.key === 'Escape') onClose();
        return;
      }
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const goNext = () => {
    if (index < group.stories.length - 1) {
      setIndex((i) => i + 1);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (index > 0) setIndex((i) => i - 1);
  };

  const sendReply = async (e) => {
    e.preventDefault();
    const text = reply.trim();
    if (!text) return;
    setSending(true);
    try {
      await storyApi.replyToStory(story._id, text);
      setReply('');
      setSentNote('Sent');
    } catch (err) {
      setSentNote(err?.response?.data?.message || 'Could not send');
    } finally {
      setSending(false);
    }
  };

  if (!story) return null;

  return (
    <div className="story-viewer-backdrop" onClick={onClose}>
      <div
        className="story-viewer"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${owner?.username}'s story`}
      >
        <div className="story-progress-row">
          {group.stories.map((s, i) => (
            <div key={s._id} className="story-progress-track">
              <div className="story-progress-fill" style={{ width: i <= index ? '100%' : '0%' }} />
            </div>
          ))}
        </div>

        <div className="story-header">
          <Avatar src={owner?.profilePicture} username={owner?.username} size={32} />
          <Link to={`/profile/${owner?.username}`} className="post-username story-owner" onClick={onClose}>
            {owner?.username}
          </Link>
          <span className="post-time story-time">{timeAgo(story.createdAt)}</span>
          {headerActions}
          <button className="story-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {story.media?.type === 'video' ? (
          <video className="story-media" src={story.media.url} autoPlay onEnded={goNext} controls={false} />
        ) : (
          <img className="story-media" src={story.media?.url} alt={`Story by ${owner?.username}`} />
        )}

        {story.mentions?.length > 0 && (
          <div className="story-mentions">
            {story.mentions.map((m) => (
              <Link key={m._id} to={`/profile/${m.username}`} onClick={onClose}>
                @{m.username}
              </Link>
            ))}
          </div>
        )}

        <button className="story-nav story-nav-prev" onClick={goPrev} aria-label="Previous story" />
        <button className="story-nav story-nav-next" onClick={goNext} aria-label="Next story" />

        {!isOwn && isActive && (
          <form className="story-reply" onSubmit={sendReply}>
            <input
              type="text"
              placeholder={`Reply to ${owner?.username}…`}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              aria-label="Reply to story"
              maxLength={1000}
            />
            <button type="submit" disabled={!reply.trim() || sending}>
              Send
            </button>
            {sentNote && <span className="story-reply-note">{sentNote}</span>}
          </form>
        )}
      </div>
    </div>
  );
}
