import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { deleteMessage, reactToMessage, MESSAGE_REACTIONS } from '@instachat/shared';
import { MoreHorizontalIcon } from './icons.jsx';

/**
 * Per-message actions: react, reply, unsend (mine; undoable, handled by
 * the page) and delete for me.
 */
export default function MessageMenu({ message, isMine, myReaction, onReply, onUnsend }) {
  const dispatch = useDispatch();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const react = async (emoji) => {
    setOpen(false);
    const result = await dispatch(
      reactToMessage({ messageId: message._id, emoji: emoji === myReaction ? null : emoji })
    );
    if (!reactToMessage.fulfilled.match(result)) {
      window.alert(result.payload || 'Failed to react');
    }
  };

  const deleteForMe = async () => {
    if (!window.confirm('Delete this message for you?')) return;
    setBusy(true);
    const result = await dispatch(deleteMessage({ messageId: message._id, mode: 'me' }));
    setBusy(false);
    setOpen(false);
    if (!deleteMessage.fulfilled.match(result)) {
      window.alert(result.payload || 'Failed to delete message');
    }
  };

  return (
    <div className="post-menu message-menu">
      <button
        type="button"
        className="icon-button"
        aria-label="Message options"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
      >
        <MoreHorizontalIcon />
      </button>

      {open && (
        <>
          <div className="post-menu-backdrop" onClick={() => setOpen(false)} />
          <div className={`post-menu-dropdown ${isMine ? '' : 'align-left'}`}>
            <div className="reaction-picker" role="group" aria-label="React">
              {MESSAGE_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className={`reaction-option ${emoji === myReaction ? 'selected' : ''}`}
                  onClick={() => react(emoji)}
                  aria-label={emoji === myReaction ? `Remove ${emoji}` : `React ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <button
              className="post-menu-item"
              onClick={() => {
                setOpen(false);
                onReply(message);
              }}
            >
              Reply
            </button>
            {isMine && (
              <button
                className="post-menu-item danger"
                onClick={() => {
                  setOpen(false);
                  onUnsend(message);
                }}
                disabled={busy}
              >
                Unsend
              </button>
            )}
            <button className="post-menu-item danger" onClick={deleteForMe} disabled={busy}>
              Delete for me
            </button>
          </div>
        </>
      )}
    </div>
  );
}
