import api from '../services/api';
import { buildQuery } from './Group.api';

/** { q?, when?: 'upcoming' | 'past' | 'mine', page?, limit? } */
export const getEvents = async (params = {}) => {
  const res = await api.get(`/events${buildQuery(params)}`);
  return res.data;
};

export const createEvent = async ({ name, description, date, location, coverImageKey }) => {
  const res = await api.post('/events', { name, description, date, location, coverImageKey });
  return res.data;
};

export const getEventById = async (eventId) => {
  const res = await api.get(`/events/${eventId}`);
  return res.data;
};

/** Host: { name?, description?, date?, location?, coverImageKey? } */
export const updateEvent = async (eventId, changes) => {
  const res = await api.patch(`/events/${eventId}`, changes);
  return res.data;
};

export const deleteEvent = async (eventId) => {
  const res = await api.delete(`/events/${eventId}`);
  return res.data;
};

export const toggleRsvp = async (eventId) => {
  const res = await api.put(`/events/${eventId}/rsvp`);
  return res.data;
};

/** { invited, skipped } */
export const inviteToEvent = async (eventId, userIds) => {
  const res = await api.post(`/events/${eventId}/invite`, { userIds });
  return res.data;
};
