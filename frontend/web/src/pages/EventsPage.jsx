import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { eventApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import { CalendarIcon, MapPinIcon, UsersIcon } from '../components/icons.jsx';
import CardCover, { CardGridSkeleton, DateChip } from '../components/community/CardCover.jsx';
import EmptyState from '../components/EmptyState.jsx';
import SearchBar from '../components/community/SearchBar.jsx';
import Tabs from '../components/community/Tabs.jsx';
import EventFormModal, { formatEventDate } from '../components/community/EventFormModal.jsx';

const TABS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'mine', label: 'Going & invited' },
  { value: 'past', label: 'Past' },
];

const RANGES = [
  { value: '', label: 'Any time' },
  { value: 'week', label: 'Next 7 days' },
  { value: 'month', label: 'Next 30 days' },
];

export default function EventsPage() {
  const navigate = useNavigate();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  const [when, setWhen] = useState('upcoming');
  const [range, setRange] = useState('');
  const [place, setPlace] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await eventApi.getEvents({
        q,
        when,
        range: when !== 'past' && range ? range : undefined,
        location: place || undefined,
      });
      setEvents(res?.data || []);
    } catch {
      setError("Couldn't load events.");
    } finally {
      setLoading(false);
    }
  }, [q, when, range, place]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleRsvp = async (ev) => {
    setEvents((prev) =>
      prev.map((x) =>
        x._id === ev._id ? { ...x, isGoing: !x.isGoing, attendeesCount: x.attendeesCount + (x.isGoing ? -1 : 1) } : x
      )
    );
    try {
      await eventApi.toggleRsvp(ev._id);
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't update your RSVP");
      load();
    }
  };

  return (
    <div className="profile-page">
      <div className="page-header-row" style={{ marginBottom: 16 }}>
        <h2 className="page-title page-title--flush">Events</h2>
        <button className="follow-button" onClick={() => setCreating(true)}>Create event</button>
      </div>

      <Tabs options={TABS} value={when} onChange={setWhen} label="Events" />
      <div className="community-toolbar">
        <SearchBar placeholder="Search events" onSearch={setQ} />
        <div className="community-filters">
          <SearchBar placeholder="City or venue" onSearch={setPlace} />
          {when !== 'past' && (
            <select className="form-input" aria-label="When" value={range} onChange={(e) => setRange(e.target.value)}>
              {RANGES.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {loading && events.length === 0 && <CardGridSkeleton />}
      {!loading && error && <EmptyState tone="error" title={error} onRetry={load} />}
      {!loading && !error && events.length === 0 && (
        q || place || range ? (
          <EmptyState title="No events match these filters" body="Try a wider date range or a different place." />
        ) : when === 'mine' ? (
          <EmptyState icon={<CalendarIcon />} title="You're not going to anything yet" body="RSVP to an event and it shows up here." action={{ onClick: () => setWhen('upcoming'), label: 'See upcoming events' }} />
        ) : when === 'past' ? (
          <EmptyState icon={<CalendarIcon />} title="No past events" />
        ) : (
          <EmptyState icon={<CalendarIcon />} title="Nothing coming up" body="Host a meetup, a party or a match and invite people." action={{ onClick: () => setCreating(true), label: 'Create event' }} />
        )
      )}

      <div className="card-grid">
        {events.map((ev) => (
          <div key={ev._id} className="entity-card">
            <Link to={`/events/${ev._id}`} className="entity-card-link">
              <CardCover src={ev.coverImage} icon={<CalendarIcon />}>
                <DateChip date={ev.date} />
                {(ev.isHost || ev.isGoing || ev.isInvited) && (
                  <span className="card-cover-badges">
                    <span className="entity-badge">{ev.isHost ? 'Hosting' : ev.isGoing ? 'Going' : 'Invited'}</span>
                  </span>
                )}
              </CardCover>
              <div className="entity-card-body">
                <div className="entity-card-title">{ev.name}</div>
                <div className="entity-card-meta">
                  <CalendarIcon />
                  {formatEventDate(ev.date)}
                </div>
                {ev.location && (
                  <div className="entity-card-meta">
                    <MapPinIcon />
                    {ev.location}
                  </div>
                )}
                <div className="entity-card-meta">
                  <UsersIcon />
                  {ev.attendeesCount} going
                </div>
                <div className="entity-card-footer">
                  <Avatar src={ev.host?.profilePicture} username={ev.host?.username} size={20} />
                  <span className="post-time">hosted by {ev.host?.username}</span>
                </div>
              </div>
            </Link>
            {!ev.isHost && when !== 'past' && (
              <div className="entity-card-actions">
                <button
                  className={`follow-button ${ev.isGoing ? 'secondary' : ''}`}
                  onClick={() => toggleRsvp(ev)}
                  aria-label={`${ev.isGoing ? 'Not going to' : 'Going to'} ${ev.name}`}
                >
                  {ev.isGoing ? 'Not going' : 'Going'}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {creating && (
        <EventFormModal onClose={() => setCreating(false)} onSaved={(ev) => navigate(`/events/${ev._id}`)} />
      )}
    </div>
  );
}
