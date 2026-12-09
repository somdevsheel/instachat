import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { eventApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import UserPicker from '../components/UserPicker.jsx';
import EventFormModal, { formatEventDate } from '../components/community/EventFormModal.jsx';
import Modal from '../components/Modal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { failureState } from '../utils/loadState.js';

function InviteModal({ event, myId, onClose }) {
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await eventApi.inviteToEvent(event._id, selected.map((u) => u._id));
      const { invited, skipped } = res.data;
      setDone(
        `Invited ${invited} ${invited === 1 ? 'person' : 'people'}${skipped ? ` (${skipped} already invited or going)` : ''}.`
      );
      setSelected([]);
    } catch (err) {
      setError(err?.response?.data?.message || "Couldn't send invites");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="invite-title">
      <h2 id="invite-title" className="modal-title">Invite people</h2>
      <p className="post-time">You can invite people you follow or who follow you.</p>
      <UserPicker
        selected={selected}
        onChange={setSelected}
        myId={myId}
        exclude={(event.attendees || []).map((a) => a._id)}
      />
      {error && <div className="form-error" role="alert">{error}</div>}
      {done && <div className="auth-info" role="status">{done}</div>}
      <div className="modal-actions">
        <button type="button" className="modal-cancel" onClick={onClose}>Close</button>
        <button type="button" className="follow-button" disabled={!selected.length || busy} onClick={send}>
          {busy ? 'Sending…' : `Invite${selected.length ? ` ${selected.length}` : ''}`}
        </button>
      </div>
    </Modal>
  );
}

export default function EventDetailPage() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const myId = useSelector((s) => s.auth.user?._id);
  const [event, setEvent] = useState(null);
  const [state, setState] = useState('loading');
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await eventApi.getEventById(eventId);
      setEvent(res.data);
      setState('ready');
    } catch (err) {
      setState(failureState(err));
    }
  }, [eventId]);

  useEffect(() => {
    setState('loading');
    load();
  }, [load]);

  if (state === 'loading') return <div className="centered-message">Loading…</div>;
  if (state === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load this event"
        body="Check your connection and try again."
        onRetry={() => {
          setState('loading');
          load();
        }}
      />
    );
  }
  if (state === 'missing') {
    return (
      <div className="empty-state" role="status">
        <h2 className="page-title">This event isn't available</h2>
        <Link to="/events" className="follow-button">Browse events</Link>
      </div>
    );
  }

  const toggleRsvp = async () => {
    try {
      await eventApi.toggleRsvp(event._id);
      load();
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't update your RSVP");
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${event.name}"? This can't be undone.`)) return;
    try {
      await eventApi.deleteEvent(event._id);
      navigate('/events', { replace: true });
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't delete the event");
    }
  };

  return (
    <div className="detail-page">
      {event.coverImage && <img className="detail-cover" src={event.coverImage} alt="" />}
      <div className="detail-header">
        <div>
          <h1 className="detail-title">
            {event.name}
            {event.isPast && <span className="entity-badge muted">Ended</span>}
          </h1>
          <div className="post-time">🗓 {formatEventDate(event.date)}</div>
          {event.location && <div className="post-time">📍 {event.location}</div>}
          <div className="post-time">
            Hosted by <Link to={`/profile/${event.host?.username}`}>{event.host?.username}</Link> · {event.attendeesCount} going
            {event.isHost && event.invitedCount ? ` · ${event.invitedCount} invited` : ''}
          </div>
        </div>
        <div className="detail-actions">
          {event.isHost ? (
            <>
              <button className="follow-button secondary" onClick={() => setEditing(true)}>Edit</button>
              <button className="follow-button secondary" onClick={remove}>Delete</button>
            </>
          ) : (
            !event.isPast && (
              <button className={`follow-button ${event.isGoing ? 'secondary' : ''}`} onClick={toggleRsvp}>
                {event.isGoing ? 'Not going' : event.isInvited ? 'Accept invite' : 'Going'}
              </button>
            )
          )}
          {event.isGoing && !event.isPast && (
            <button className="follow-button" onClick={() => setInviting(true)}>Invite</button>
          )}
        </div>
      </div>

      {event.description && (
        <section className="detail-section">
          <h3>About</h3>
          <p className="detail-description">{event.description}</p>
        </section>
      )}

      <section className="detail-section" aria-label="Going">
        <h3>Going ({event.attendeesCount})</h3>
        {event.attendees.map((a) => (
          <div key={a._id} className="person-row">
            <Avatar src={a.profilePicture} username={a.username} size={32} />
            <Link className="post-username" to={`/profile/${a.username}`}>{a.username}</Link>
            {String(a._id) === String(event.host?._id) && <span className="entity-badge">Host</span>}
          </div>
        ))}
      </section>

      {editing && <EventFormModal event={event} onClose={() => setEditing(false)} onSaved={(ev) => setEvent((old) => ({ ...old, ...ev }))} />}
      {inviting && <InviteModal event={event} myId={myId} onClose={() => setInviting(false)} />}
    </div>
  );
}
