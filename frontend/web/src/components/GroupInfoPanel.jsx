import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate, Link } from 'react-router-dom';
import { chatApi, chatUpserted, chatRemoved, isGroupAdmin } from '@instachat/shared';
import Avatar from './Avatar.jsx';
import UserPicker from './UserPicker.jsx';
import Modal from './Modal.jsx';

/**
 * Group details: members, and for admins rename / add / remove / admin
 * changes. Everyone can leave.
 */
export default function GroupInfoPanel({ chat, myId, onClose }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const amAdmin = isGroupAdmin(chat, myId);
  const [name, setName] = useState(chat.groupName || '');
  const [adding, setAdding] = useState(false);
  const [toAdd, setToAdd] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      const res = await fn();
      if (res?.data?._id) dispatch(chatUpserted(res.data));
      return true;
    } catch (err) {
      setError(err?.response?.data?.message || 'Something went wrong');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const rename = (e) => {
    e.preventDefault();
    run(() => chatApi.renameGroup(chat._id, name.trim()));
  };

  const add = async () => {
    const ok = await run(() => chatApi.addGroupMembers(chat._id, toAdd.map((u) => u._id)));
    if (ok) {
      setToAdd([]);
      setAdding(false);
    }
  };

  const remove = (member) => {
    if (!window.confirm(`Remove ${member.username} from the group?`)) return;
    run(() => chatApi.removeGroupMember(chat._id, member._id));
  };

  const toggleAdmin = (member, admin) => run(() => chatApi.setGroupAdmin(chat._id, member._id, admin));

  const leave = async () => {
    if (!window.confirm('Leave this group? You will stop getting its messages.')) return;
    const ok = await run(() => chatApi.removeGroupMember(chat._id, myId));
    if (ok) {
      dispatch(chatRemoved(chat._id));
      navigate('/messages');
    }
  };

  return (
    <Modal onClose={onClose} className="group-info" labelledBy="group-info-title">
      <h2 id="group-info-title" className="modal-title modal-title--tight">
        Group details
      </h2>

      {amAdmin ? (
        <form className="group-rename" onSubmit={rename}>
          <input
            className="form-input"
            value={name}
            maxLength={60}
            placeholder="Group name"
            onChange={(e) => setName(e.target.value)}
            aria-label="Group name"
          />
          <button type="submit" className="follow-button" disabled={busy || name.trim() === (chat.groupName || '')}>
            Save
          </button>
        </form>
      ) : (
        chat.groupName && <div className="post-username">{chat.groupName}</div>
      )}

      <div className="form-label">{chat.participants.length} members</div>
      <ul className="group-members">
        {chat.participants.map((m) => {
          const memberIsAdmin = isGroupAdmin(chat, m._id);
          const isMe = m._id === myId;
          return (
            <li key={m._id} className="group-member">
              <Link to={`/profile/${m.username}`} className="group-member-link" onClick={onClose}>
                <Avatar src={m.profilePicture} username={m.username} size={32} />
                <span>
                  {m.username}
                  {isMe && ' (you)'}
                </span>
              </Link>
              {memberIsAdmin && <span className="group-admin-badge">Admin</span>}
              {amAdmin && !isMe && (
                <span className="group-member-actions">
                  <button type="button" className="comment-reply-btn" disabled={busy} onClick={() => toggleAdmin(m, !memberIsAdmin)}>
                    {memberIsAdmin ? 'Remove admin' : 'Make admin'}
                  </button>
                  <button type="button" className="comment-reply-btn danger" disabled={busy} onClick={() => remove(m)}>
                    Remove
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {amAdmin &&
        (adding ? (
          <div className="group-add">
            <UserPicker
              selected={toAdd}
              onChange={setToAdd}
              myId={myId}
              exclude={chat.participants.map((p) => p._id)}
            />
            <div className="modal-actions">
              <button type="button" className="modal-cancel" onClick={() => setAdding(false)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="follow-button" onClick={add} disabled={!toAdd.length || busy}>
                Add
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="follow-button secondary" onClick={() => setAdding(true)}>
            Add people
          </button>
        ))}

      {error && <div className="form-error">{error}</div>}

      <div className="modal-actions">
        <button type="button" className="modal-cancel danger" onClick={leave} disabled={busy}>
          Leave group
        </button>
        <button type="button" className="modal-cancel" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
