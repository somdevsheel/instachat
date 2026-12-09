import React, { useState } from 'react';
import { groupApi } from '@instachat/shared';
import ImagePicker, { uploadPicked, itemsFromUrls } from './ImagePicker.jsx';
import Modal from '../Modal.jsx';

/** Create a group, or edit one (pass `group`). */
export default function GroupFormModal({ group, onClose, onSaved }) {
  const [name, setName] = useState(group?.name || '');
  const [description, setDescription] = useState(group?.description || '');
  const [cover, setCover] = useState(itemsFromUrls(group?.coverImage ? [group.coverImage] : []));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      const [coverImageKey] = await uploadPicked(cover);
      const body = { name: name.trim(), description };
      let res;
      if (group) {
        const coverChanged = (cover[0]?.url || null) !== (group.coverImage || null);
        res = await groupApi.updateGroup(group._id, coverChanged ? { ...body, coverImageKey: coverImageKey || null } : body);
      } else {
        res = await groupApi.createGroup({ ...body, coverImageKey });
      }
      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Couldn't save the group");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="group-form-title">
      <h2 id="group-form-title" className="modal-title">{group ? 'Edit group' : 'New group'}</h2>
      <form onSubmit={submit}>
        <ImagePicker items={cover} onChange={setCover} label="Add a cover photo" />
        <label className="form-label" htmlFor="group-name">Name</label>
        <input id="group-name" className="form-input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} required />
        <label className="form-label" htmlFor="group-desc">Description</label>
        <textarea
          id="group-desc"
          className="form-input"
          rows={3}
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="modal-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="follow-button" disabled={!name.trim() || submitting}>
            {submitting ? 'Saving…' : group ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
