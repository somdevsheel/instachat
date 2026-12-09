import React, { useState } from 'react';
import { eventApi } from '@instachat/shared';
import ImagePicker, { uploadPicked, itemsFromUrls } from './ImagePicker.jsx';
import Modal from '../Modal.jsx';

/** <input type="datetime-local"> value for a date, in local time. */
const toLocalInput = (d) => {
  if (!d) return '';
  const date = new Date(d);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Create an event, or edit one (pass `event`). */
export default function EventFormModal({ event, onClose, onSaved }) {
  const [name, setName] = useState(event?.name || '');
  const [date, setDate] = useState(toLocalInput(event?.date));
  const [location, setLocation] = useState(event?.location || '');
  const [description, setDescription] = useState(event?.description || '');
  const [cover, setCover] = useState(itemsFromUrls(event?.coverImage ? [event.coverImage] : []));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !date) return;
    setSubmitting(true);
    setError('');
    try {
      const [coverImageKey] = await uploadPicked(cover);
      const body = { name: name.trim(), date: new Date(date).toISOString(), location, description };
      let res;
      if (event) {
        const coverChanged = (cover[0]?.url || null) !== (event.coverImage || null);
        res = await eventApi.updateEvent(event._id, coverChanged ? { ...body, coverImageKey: coverImageKey || null } : body);
      } else {
        res = await eventApi.createEvent({ ...body, coverImageKey });
      }
      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Couldn't save the event");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="event-form-title">
      <h2 id="event-form-title" className="modal-title">{event ? 'Edit event' : 'New event'}</h2>
      <form onSubmit={submit}>
        <ImagePicker items={cover} onChange={setCover} label="Add a cover photo" />
        <label className="form-label" htmlFor="event-name">Name</label>
        <input id="event-name" className="form-input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} required />
        <label className="form-label" htmlFor="event-date">Date and time</label>
        <input id="event-date" type="datetime-local" className="form-input" value={date} onChange={(e) => setDate(e.target.value)} required />
        <label className="form-label" htmlFor="event-location">Location</label>
        <input id="event-location" className="form-input" value={location} onChange={(e) => setLocation(e.target.value)} />
        <label className="form-label" htmlFor="event-desc">Description</label>
        <textarea id="event-desc" className="form-input" rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="modal-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="follow-button" disabled={!name.trim() || !date || submitting}>
            {submitting ? 'Saving…' : event ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export const formatEventDate = (d) =>
  new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
