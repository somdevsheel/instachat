import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { createGroup } from '@instachat/shared';
import UserPicker from './UserPicker.jsx';
import Modal from './Modal.jsx';

/** Create a group chat: a name (optional) and at least two people. */
export default function NewGroupModal({ onClose }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const myId = useSelector((state) => state.auth.user?._id);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async () => {
    setSubmitting(true);
    setError('');
    const result = await dispatch(
      createGroup({ name: name.trim(), userIds: selected.map((u) => u._id) })
    );
    if (createGroup.fulfilled.match(result)) {
      onClose();
      navigate(`/messages/${result.payload._id}`);
    } else {
      setError(result.payload || 'Could not create the group');
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="new-group-title">
      <h2 id="new-group-title" className="modal-title modal-title--tight">
        New group
      </h2>
      <label className="form-label" htmlFor="group-name">
        Group name (optional)
      </label>
      <input
        id="group-name"
        className="form-input"
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="form-label" id="new-group-people">People (at least 2)</div>
      <UserPicker selected={selected} onChange={setSelected} myId={myId} />
      {error && <div className="form-error">{error}</div>}
      <div className="modal-actions">
        <button type="button" className="modal-cancel" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button
          type="button"
          className="follow-button"
          onClick={handleCreate}
          disabled={selected.length < 2 || submitting}
        >
          {submitting ? 'Creating…' : 'Create'}
        </button>
      </div>
    </Modal>
  );
}
