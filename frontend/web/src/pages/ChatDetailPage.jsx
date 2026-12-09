import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useLocation, useNavigate, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  fetchMessages,
  fetchOlderMessages,
  fetchChats,
  sendMessage,
  reactToMessage,
  UNSEND_UNDO_MS,
  addMessage,
  markChatRead,
  messagesDelivered,
  messageStatus,
  messageStatusLabel,
  presenceLabel,
  messageDeleted,
  messageReactionUpdated,
  scheduleUnsend,
  clearMessages,
  joinChatRoom,
  leaveChatRoom,
  emitTyping,
  emitStopTyping,
  initSocket,
  chatApi,
  marketplaceApi,
  chatTitle,
  otherParticipant,
  refreshChat,
  mediaSources,
} from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import GroupInfoPanel from '../components/GroupInfoPanel.jsx';
import { GroupAvatar } from './MessagesPage.jsx';
import { SendIcon, ImageIcon, XIcon } from '../components/icons.jsx';
import { uploadMediaFile } from '../utils/uploadMedia.js';
import MessageMenu from '../components/MessageMenu.jsx';
import { useDialog } from '../components/Modal.jsx';

function MessageAttachment({ attachment, onOpen }) {
  if (!attachment) return null;
  const src = attachment.variants?.original;
  if (!src) return null;

  return attachment.type === 'video' ? (
    <video className="message-attachment" src={src} controls />
  ) : (
    <img
      className="message-attachment"
      src={src}
      alt="Image attachment"
      loading="lazy"
      decoding="async"
      onClick={() => onOpen(attachment)}
    />
  );
}

function AttachmentLightbox({ attachment, onClose }) {
  if (!attachment) return null;
  return <AttachmentLightboxOpen attachment={attachment} onClose={onClose} />;
}

function AttachmentLightboxOpen({ attachment, onClose }) {
  const boxRef = useRef(null);
  useDialog(boxRef, onClose);
  const src = attachment.variants?.original;

  return (
    <div
      ref={boxRef}
      className="attachment-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={attachment.type === 'video' ? 'Video attachment' : 'Image attachment'}
      tabIndex={-1}
      onClick={onClose}
    >
      <button className="attachment-lightbox-close" onClick={onClose} aria-label="Close">
        <XIcon size={20} />
      </button>
      {attachment.type === 'video' ? (
        <video
          className="attachment-lightbox-media"
          src={src}
          controls
          autoPlay
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <img
          className="attachment-lightbox-media"
          src={src}
          alt=""
          onClick={(e) => e.stopPropagation()}
        />
      )}
    </div>
  );
}

/** Short text for a message being quoted (reply bar, quote in a bubble). */
const quotePreview = (m) => {
  if (!m || m.deletedForEveryone) return 'Original message unavailable';
  if (m.text) return m.text;
  if (m.type === 'image' || m.attachment?.type === 'image') return 'Photo';
  if (m.type === 'video' || m.attachment?.type === 'video') return 'Video';
  if (m.sharedPost || m.sharedReel || m.type === 'post' || m.type === 'reel') return 'Shared post';
  return 'Message';
};

function ReplyQuote({ replyTo, isMine }) {
  // Populated by the API; a bare id (or null) means it's gone.
  const quoted = replyTo && typeof replyTo === 'object' ? replyTo : null;
  return (
    <div className={`reply-quote ${isMine ? 'mine' : ''}`}>
      {quoted?.sender?.username && !quoted.deletedForEveryone && (
        <div className="reply-quote-author">{quoted.sender.username}</div>
      )}
      <div className="reply-quote-text">{quotePreview(quoted)}</div>
    </div>
  );
}

/** Reaction chips under a bubble; clicking mine removes it. */
function Reactions({ reactions, myId, onRemoveMine }) {
  if (!reactions?.length) return null;
  const counts = new Map();
  for (const r of reactions) counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1);
  const mine = reactions.find((r) => String(r.user) === myId)?.emoji;
  return (
    <div className="message-reactions">
      {[...counts].map(([emoji, n]) => (
        <button
          key={emoji}
          type="button"
          className={`message-reaction ${emoji === mine ? 'mine' : ''}`}
          onClick={emoji === mine ? onRemoveMine : undefined}
          title={emoji === mine ? 'Remove your reaction' : undefined}
        >
          {emoji}
          {n > 1 && <span>{n}</span>}
        </button>
      ))}
    </div>
  );
}

function SharedContentCard({ msg }) {
  const shared = msg.sharedPost || msg.sharedReel;
  if (!shared) return <em>Shared content unavailable</em>;

  const thumb = msg.sharedPost
    ? mediaSources(msg.sharedPost.media, 'grid').src
    : msg.sharedReel?.thumbnailUrl;

  return (
    <Link to={`/profile/${shared.user?.username}`} className="shared-content-card">
      {thumb && <img src={thumb} alt="" loading="lazy" decoding="async" />}
      <div className="shared-content-body">
        <div className="post-username">{shared.user?.username}</div>
        {shared.caption && <div className="post-time">{shared.caption}</div>}
        <div className="post-time">{msg.sharedReel ? 'Reel' : 'Post'}</div>
      </div>
    </Link>
  );
}

export default function ChatDetailPage() {
  const { chatId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const { messages, loading, loadingOlder, hasMoreMessages, chats, chatsLoading } = useSelector(
    (state) => state.chat
  );
  const { user } = useSelector((state) => state.auth);

  const [text, setText] = useState('');
  const [otherTyping, setOtherTyping] = useState(false);
  const [lightboxAttachment, setLightboxAttachment] = useState(null);
  const [pendingAttachment, setPendingAttachment] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  // { messageId, undo } while an unsend can still be undone.
  const [unsendToast, setUnsendToast] = useState(null);
  const bottomRef = useRef(null);
  const listRef = useRef(null);
  const prevScrollHeightRef = useRef(null);
  const didInitialScrollRef = useRef(false);
  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);
  const fileInputRef = useRef(null);

  const chatFromList = chats.find((c) => c._id === chatId);
  const isGroup = !!chatFromList?.isGroup;
  const other = otherParticipant(chatFromList, user?._id);
  const receiverId = isGroup ? null : location.state?.receiverId || other?._id;
  const username = isGroup
    ? chatTitle(chatFromList, user?._id)
    : location.state?.username || other?.username;

  useEffect(() => {
    if (chats.length === 0) {
      dispatch(fetchChats());
    }
  }, [dispatch, chats.length]);

  // 1-to-1: "Active now" / "Active 5 minutes ago" under the name,
  // refreshed every minute while the chat is open.
  const [presence, setPresence] = useState('');
  useEffect(() => {
    if (isGroup || !chatId) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const res = await chatApi.getChatDetails(chatId);
        const them = otherParticipant(res.data, user?._id);
        if (alive) setPresence(presenceLabel(them));
      } catch {
        if (alive) setPresence('');
      }
    };
    load();
    const timer = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [chatId, isGroup, user?._id]);

  // Opened a chat that isn't in the loaded inbox (e.g. a link): load it.
  useEffect(() => {
    if (!chatsLoading && chats.length > 0 && !chatFromList) dispatch(refreshChat(chatId));
  }, [dispatch, chatId, chatsLoading, chats.length, chatFromList]);

  useEffect(() => {
    dispatch(fetchMessages(chatId));
    joinChatRoom(chatId);

    const handleIncoming = (message) => {
      if (message.chat === chatId) {
        dispatch(addMessage(message));
      }
    };

    // Fired when the other participant reads what I've sent in this chat.
    const handleRead = (data) => {
      if (data.chatId === chatId) {
        dispatch(markChatRead({ readerId: data.readerId, myUserId: user?._id }));
      }
    };

    const handleDelivered = (data) => {
      if (String(data.chatId) === chatId) dispatch(messagesDelivered(data));
    };

    const handleTyping = () => setOtherTyping(true);
    const handleStopTyping = () => setOtherTyping(false);

    // Fired for the OTHER participant when I delete a message — the
    // deleter's own view is updated locally by the deleteMessage thunk.
    const handleDeleted = (data) => {
      if (data.chatId === chatId) {
        dispatch(messageDeleted(data));
      }
    };

    // Removed from this group (or it was deleted) while it's open.
    const handleRemoved = (data) => {
      if (data.chatId === chatId) navigate('/messages');
    };

    const handleReaction = (data) => {
      if (String(data.chatId) === chatId) {
        dispatch(messageReactionUpdated(data));
      }
    };

    // initSocket() resolves once the real connection is ready — calling
    // getSocket() synchronously here would often return null (the socket
    // is still awaiting its token lookup right after login/page load),
    // silently skipping these listeners for the rest of this mount.
    let cancelled = false;
    let boundSocket = null;

    initSocket().then((socket) => {
      if (cancelled || !socket) return;
      boundSocket = socket;
      socket.on('message_received', handleIncoming);
      socket.on('messages_read', handleRead);
      socket.on('messages_delivered', handleDelivered);
      socket.on('typing', handleTyping);
      socket.on('stop_typing', handleStopTyping);
      socket.on('message_deleted', handleDeleted);
      socket.on('message_reaction', handleReaction);
      socket.on('removed_from_group', handleRemoved);
    });

    return () => {
      cancelled = true;
      leaveChatRoom(chatId);
      boundSocket?.off('message_received', handleIncoming);
      boundSocket?.off('messages_read', handleRead);
      boundSocket?.off('messages_delivered', handleDelivered);
      boundSocket?.off('typing', handleTyping);
      boundSocket?.off('stop_typing', handleStopTyping);
      boundSocket?.off('message_deleted', handleDeleted);
      boundSocket?.off('message_reaction', handleReaction);
      boundSocket?.off('removed_from_group', handleRemoved);
      setReplyingTo(null);

      clearTimeout(typingTimeoutRef.current);
      if (isTypingRef.current) {
        isTypingRef.current = false;
        emitStopTyping(chatId);
      }
      setOtherTyping(false);

      dispatch(clearMessages());
    };
  }, [dispatch, chatId, user?._id, navigate]);

  // Keyed on the newest message (not the whole array) so loading older
  // messages at the top doesn't scroll to the bottom or re-mark as read.
  const newestMessageId = messages[messages.length - 1]?._id;

  useEffect(() => {
    didInitialScrollRef.current = false;
  }, [chatId]);

  useEffect(() => {
    if (!newestMessageId) return;
    // First paint jumps straight to the bottom; later messages animate.
    bottomRef.current?.scrollIntoView({
      behavior: didInitialScrollRef.current ? 'smooth' : 'auto',
    });
    didInitialScrollRef.current = true;

    // Tell the backend I've seen what's currently in this chat — covers
    // both opening the chat and new messages arriving while it's open.
    chatApi.markChatRead(chatId).catch(() => {});
  }, [newestMessageId, chatId]);

  // Near the top: fetch the previous page.
  const handleMessagesScroll = () => {
    const el = listRef.current;
    if (!el || !didInitialScrollRef.current) return;
    if (el.scrollTop < 150 && hasMoreMessages && !loadingOlder && !loading) {
      prevScrollHeightRef.current = el.scrollHeight;
      dispatch(fetchOlderMessages(chatId));
    }
  };

  // After older messages are prepended, keep the same message under the
  // user's eyes by offsetting scrollTop by the height that was added.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || prevScrollHeightRef.current == null || loadingOlder) return;
    el.scrollTop += el.scrollHeight - prevScrollHeightRef.current;
    prevScrollHeightRef.current = null;
  }, [messages, loadingOlder]);

  useEffect(() => {
    if (otherTyping) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [otherTyping]);

  // The unsend toast closes itself when the undo window ends.
  useEffect(() => {
    if (!unsendToast) return undefined;
    const t = setTimeout(() => setUnsendToast(null), UNSEND_UNDO_MS);
    return () => clearTimeout(t);
  }, [unsendToast]);

  const handleUnsend = (msg) => {
    if (replyingTo?._id === msg._id) setReplyingTo(null);
    const undo = scheduleUnsend(dispatch, msg._id);
    setUnsendToast({ messageId: msg._id, undo });
  };

  const handleUndoUnsend = () => {
    unsendToast?.undo();
    setUnsendToast(null);
  };

  const stopTypingNow = () => {
    clearTimeout(typingTimeoutRef.current);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      emitStopTyping(chatId);
    }
  };

  const handleTextChange = (e) => {
    const value = e.target.value;
    setText(value);

    if (!value.trim()) {
      stopTypingNow();
      return;
    }

    if (!isTypingRef.current) {
      isTypingRef.current = true;
      emitTyping(chatId);
    }

    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(stopTypingNow, 2000);
  };

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      window.alert('Only photos and videos can be attached');
      return;
    }

    if (pendingAttachment?.previewUrl) {
      URL.revokeObjectURL(pendingAttachment.previewUrl);
    }

    setPendingAttachment({
      file,
      previewUrl: URL.createObjectURL(file),
      mediaType: file.type.startsWith('video/') ? 'video' : 'image',
    });
  };

  const clearAttachment = () => {
    if (pendingAttachment?.previewUrl) {
      URL.revokeObjectURL(pendingAttachment.previewUrl);
    }
    setPendingAttachment(null);
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if ((!trimmed && !pendingAttachment) || (!isGroup && !receiverId) || uploading) return;

    stopTypingNow();

    let attachment;
    if (pendingAttachment) {
      setUploading(true);
      try {
        const { key, mediaType } = await uploadMediaFile(pendingAttachment.file, 'chat');
        attachment = { type: mediaType, originalKey: key };
      } catch {
        setUploading(false);
        window.alert('Failed to upload attachment');
        return;
      }
    }

    const replyTo = replyingTo?._id;
    setText('');
    clearAttachment();
    setReplyingTo(null);
    setUploading(false);
    const result = await dispatch(
      sendMessage({ chatId, receiverId: receiverId || undefined, text: trimmed, attachment, replyTo })
    );
    if (sendMessage.rejected.match(result)) {
      window.alert(result.payload || 'Failed to send message');
    }
  };

  return (
    <div className="chat-detail-page">
      <div className="chat-detail-header">
        <button className="back-button" onClick={() => navigate('/messages')}>
          ←
        </button>
        {isGroup ? (
          <>
            <GroupAvatar chat={chatFromList} myId={user?._id} size={32} />
            <button
              type="button"
              className="chat-header-title"
              onClick={() => setShowGroupInfo(true)}
              aria-label="Group details"
            >
              <span className="post-username">{username}</span>
              <span className="post-time">{chatFromList.participants.length} members · details</span>
            </button>
          </>
        ) : (
          <>
            {other && (
              <span className="avatar-presence">
                <Avatar src={other.profilePicture} username={other.username} size={32} />
                {presence === 'Active now' && <span className="online-dot" aria-hidden="true" />}
              </span>
            )}
            <span className="chat-header-title static">
              <span className="post-username">{username || 'Chat'}</span>
              {presence && <span className="post-time">{presence}</span>}
            </span>
          </>
        )}
      </div>

      {showGroupInfo && chatFromList && (
        <GroupInfoPanel chat={chatFromList} myId={user?._id} onClose={() => setShowGroupInfo(false)} />
      )}

      <div className="chat-messages" ref={listRef} onScroll={handleMessagesScroll}>
        {loading && <div className="centered-message">Loading…</div>}
        {loadingOlder && <div className="chat-older-loading">Loading earlier messages…</div>}
        {(() => {
          const lastMineIndex = [...messages]
            .map((m, i) => ({ m, i }))
            .reverse()
            .find(({ m }) => m.sender?._id === user?._id)?.i;

          return messages.map((msg, i) => {
            if (msg.pendingUnsend) return null;
            if (msg.type === 'system') {
              return (
                <div key={msg._id} className="message-system">
                  {msg.text}
                </div>
              );
            }
            const isMine = msg.sender?._id === user?._id;
            // Group chats: name the sender above the first of their run.
            const prev = messages[i - 1];
            const showSender =
              isGroup && !isMine && (prev?.type === 'system' || prev?.sender?._id !== msg.sender?._id);

            const myReaction = msg.reactions?.find((r) => String(r.user) === user?._id)?.emoji;
            const menu = !msg.deletedForEveryone && (
              <MessageMenu
                message={msg}
                isMine={isMine}
                myReaction={myReaction}
                onReply={setReplyingTo}
                onUnsend={handleUnsend}
              />
            );

            return (
              <React.Fragment key={msg._id}>
                {showSender && <div className="message-sender-name">{msg.sender?.username}</div>}
                <div className={`message-row ${isMine ? 'mine' : 'theirs'}`}>
                  {isMine && menu}
                  <div className={`message-bubble ${isMine ? 'mine' : 'theirs'} ${msg.sharedPost || msg.sharedReel || msg.attachment ? 'shared' : ''}`}>
                    {msg.replyTo !== undefined && msg.replyTo !== null && !msg.deletedForEveryone && (
                      <ReplyQuote replyTo={msg.replyTo} isMine={isMine} />
                    )}
                    {msg.listing && !msg.deletedForEveryone && (
                      <Link to={`/marketplace/${msg.listing._id}`} className="message-listing-card">
                        {msg.listing.image && <img src={msg.listing.image} alt="" loading="lazy" decoding="async" />}
                        <span>
                          <strong>{msg.listing.title}</strong>
                          <br />
                          {msg.listing.isSold ? 'Sold' : marketplaceApi.formatPrice(msg.listing.price)}
                        </span>
                      </Link>
                    )}
                    {msg.deletedForEveryone ? (
                      <em>Message deleted</em>
                    ) : msg.sharedPost || msg.sharedReel ? (
                      <SharedContentCard msg={msg} />
                    ) : msg.attachment ? (
                      <>
                        <MessageAttachment attachment={msg.attachment} onOpen={setLightboxAttachment} />
                        {msg.text && <div className="message-attachment-caption">{msg.text}</div>}
                      </>
                    ) : (
                      msg.text
                    )}
                  </div>
                  {!isMine && menu}
                </div>
                {!msg.deletedForEveryone && (
                  <Reactions
                    reactions={msg.reactions}
                    myId={user?._id}
                    onRemoveMine={() => dispatch(reactToMessage({ messageId: msg._id, emoji: null }))}
                  />
                )}
                {isMine && i === lastMineIndex && (
                  <div className="message-status">
                    {messageStatusLabel(messageStatus(msg, user?._id), isGroup)}
                  </div>
                )}
              </React.Fragment>
            );
          });
        })()}
        {otherTyping && (
          <div className="typing-indicator">
            <span />
            <span />
            <span />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {lightboxAttachment && (
        <AttachmentLightbox
          attachment={lightboxAttachment}
          onClose={() => setLightboxAttachment(null)}
        />
      )}

      {unsendToast && (
        <div className="undo-toast" role="status">
          <span>Message unsent</span>
          <button type="button" onClick={handleUndoUnsend}>
            Undo
          </button>
        </div>
      )}

      {replyingTo && (
        <div className="reply-bar">
          <div className="reply-bar-body">
            <div className="reply-quote-author">
              Replying to {replyingTo.sender?._id === user?._id ? 'yourself' : replyingTo.sender?.username || username}
            </div>
            <div className="reply-quote-text">{quotePreview(replyingTo)}</div>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => setReplyingTo(null)}
            aria-label="Cancel reply"
          >
            <XIcon size={16} />
          </button>
        </div>
      )}

      {pendingAttachment && (
        <div className="attachment-preview-bar">
          {pendingAttachment.mediaType === 'video' ? (
            <video className="attachment-preview-thumb" src={pendingAttachment.previewUrl} />
          ) : (
            <img className="attachment-preview-thumb" src={pendingAttachment.previewUrl} alt="" />
          )}
          <span className="post-time">
            {uploading ? 'Uploading…' : pendingAttachment.file.name}
          </span>
          <button
            type="button"
            className="icon-button attachment-remove-btn"
            onClick={clearAttachment}
            disabled={uploading}
            aria-label="Remove attachment"
          >
            <XIcon size={16} />
          </button>
        </div>
      )}

      <form className="chat-input-bar" onSubmit={handleSend}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={handleFileSelect}
        />
        <button
          type="button"
          className="icon-button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach photo or video"
        >
          <ImageIcon />
        </button>
        <input
          type="text"
          placeholder="Message…"
          value={text}
          onChange={handleTextChange}
        />
        <button
          type="submit"
          className="icon-button"
          disabled={(!text.trim() && !pendingAttachment) || uploading}
        >
          <SendIcon />
        </button>
      </form>
    </div>
  );
}
