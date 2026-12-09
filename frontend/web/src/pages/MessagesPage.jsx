import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { fetchChats, chatTitle, otherParticipant, lastMessagePreview } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import NewGroupModal from '../components/NewGroupModal.jsx';
import { timeAgo } from '../utils/timeAgo.js';
import EmptyState from '../components/EmptyState.jsx';
import { ListSkeleton } from '../components/Skeleton.jsx';
import { MessagesIcon } from '../components/icons.jsx';

/** Two overlapping member avatars for a group. */
export function GroupAvatar({ chat, myId, size = 48 }) {
  const others = (chat.participants || []).filter((p) => p._id !== myId).slice(0, 2);
  const small = Math.round(size * 0.7);
  return (
    <span className="group-avatar" style={{ width: size, height: size }}>
      {others.map((p) => (
        <Avatar key={p._id} src={p.profilePicture} username={p.username} size={small} />
      ))}
    </span>
  );
}

export default function MessagesPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { chats, chatsLoading, error } = useSelector((state) => state.chat);
  const { user } = useSelector((state) => state.auth);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    dispatch(fetchChats());
  }, [dispatch]);

  return (
    <div className="messages-page">
      <div className="messages-header">
        <h2 className="page-title">Messages</h2>
        <button type="button" className="follow-button secondary" onClick={() => setCreating(true)}>
          New group
        </button>
      </div>

      {chatsLoading && chats.length === 0 && <ListSkeleton />}
      {!chatsLoading && error && chats.length === 0 && (
        <EmptyState tone="error" title="Couldn't load your messages" body={error} onRetry={() => dispatch(fetchChats())} />
      )}
      {!chatsLoading && !error && chats.length === 0 && (
        <EmptyState
          icon={<MessagesIcon />}
          title="No conversations yet"
          body="Message someone from their profile, or start a group."
          action={{ to: '/search', label: 'Find people' }}
        />
      )}

      <ul className="chat-list">
        {chats.map((chat) => {
          const other = otherParticipant(chat, user?._id);
          if (!chat.isGroup && !other) return null;
          const title = chatTitle(chat, user?._id);

          return (
            <li key={chat._id}>
              <button
                className="chat-list-item"
                onClick={() =>
                  navigate(`/messages/${chat._id}`, {
                    state: chat.isGroup ? {} : { receiverId: other._id, username: other.username },
                  })
                }
              >
                {chat.isGroup ? (
                  <GroupAvatar chat={chat} myId={user?._id} />
                ) : (
                  <span className="avatar-presence">
                    <Avatar src={other.profilePicture} username={other.username} size={48} />
                    {other.online && <span className="online-dot" aria-label="Active now" />}
                  </span>
                )}
                <div className="chat-list-item-body">
                  <div className="post-username">{title}</div>
                  <div className={`chat-preview ${chat.unreadCount ? 'unread' : ''}`}>
                    {lastMessagePreview(chat, user?._id) || 'Start a conversation'}
                  </div>
                </div>
                {chat.lastMessage?.createdAt && (
                  <span className="post-time">{timeAgo(chat.lastMessage.createdAt)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {creating && <NewGroupModal onClose={() => setCreating(false)} />}
    </div>
  );
}
