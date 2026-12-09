/**
 * ======================================================
 * EVENTS
 * ======================================================
 *   GET    /events?q=&when=upcoming|past|mine   list / search (upcoming by default)
 *   POST   /events                     { name, date, description?, location?, coverImageKey? }
 *   GET    /events/:eventId            detail (attendees, isGoing, isHost)
 *   PATCH  /events/:eventId            host: any of the create fields (coverImageKey null removes)
 *   DELETE /events/:eventId            host
 *   PUT    /events/:eventId/rsvp       going / not going (the host is always going)
 *   POST   /events/:eventId/invite     { userIds } host or anyone going; people they
 *                                      follow or who follow them; sends `event_invite`
 *
 * Attendees get an `event_reminder` notification about an hour before
 * (jobs/eventReminders.js).
 */
const mongoose = require('mongoose');
const Event = require('../models/Event');
const User = require('../models/user.model');
const catchAsync = require('../utils/catchAsync');
const getPagination = require('../utils/pagination');
const escapeRegex = require('../utils/escapeRegex');
const str = require('../utils/str');
const graph = require('../services/graph.service');
const notificationService = require('../services/notification.service');
const { verifyUploadedMedia } = require('../utils/verifyUpload');
const { deleteS3Keys } = require('../utils/s3Media');
const logger = require('../utils/logger');

const CDN_BASE_URL =
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

const idOf = (v) => String(v?._id || v);
const notFound = (res) => res.status(404).json({ success: false, message: 'Event not found' });
const bad = (res, message) => res.status(400).json({ success: false, message });
const MAX_INVITES = 50;
// Events stay "upcoming" for a few hours after they start.
const UPCOMING_GRACE_MS = 6 * 60 * 60 * 1000;

const parseDate = (value) => {
  const d = new Date(value);
  return value && !isNaN(d.getTime()) ? d : null;
};

const loadEvent = async (eventId) => (mongoose.isValidObjectId(eventId) ? Event.findById(eventId) : null);

const coverFromKey = async (key, userId) => {
  await verifyUploadedMedia(key, userId, 'image');
  return { key, url: `${CDN_BASE_URL}/${key}` };
};

/* ======================================================
   CREATE
====================================================== */
exports.createEvent = catchAsync(async (req, res) => {
  const { name, description, date, location, coverImageKey } = req.body || {};
  const userId = req.user.id;

  if (typeof name !== 'string' || !name.trim()) return bad(res, 'Event name is required');
  const when = parseDate(date);
  if (!when) return bad(res, 'A valid date is required');
  if (when.getTime() < Date.now() - 60 * 60 * 1000) return bad(res, "An event can't start in the past");

  const cover = coverImageKey ? await coverFromKey(coverImageKey, userId) : null;
  const event = await Event.create({
    name: name.trim(),
    description: str(description) || '',
    date: when,
    location: str(location) || '',
    coverImage: cover?.url || null,
    coverKey: cover?.key || null,
    host: userId,
    attendees: [userId],
  });

  await event.populate('host', 'username profilePicture');
  res.status(201).json({
    success: true,
    data: { ...event.toObject(), coverKey: undefined, invited: undefined, attendeesCount: 1, isGoing: true, isHost: true },
  });
});

/* ======================================================
   LIST / SEARCH
====================================================== */
exports.getEvents = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { limit, skip } = getPagination(req.query);
  const blocked = await graph.getBlockedEitherWayIds(userId);
  const since = new Date(Date.now() - UPCOMING_GRACE_MS);

  const filter = { host: { $nin: blocked } };
  const q = str(req.query.q);
  if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };

  let sort = { date: 1 };
  if (req.query.when === 'past') {
    filter.date = { $lt: since };
    sort = { date: -1 };
  } else if (req.query.when === 'mine') {
    filter.$or = [{ host: userId }, { attendees: userId }, { invited: userId }];
    filter.date = { $gte: since };
  } else {
    filter.date = { $gte: since };
  }
  // Upcoming only: range=week|month caps how far ahead; location matches
  // the free-text place.
  const RANGE_DAYS = { week: 7, month: 31 };
  if (req.query.when !== 'past' && RANGE_DAYS[req.query.range]) {
    filter.date.$lte = new Date(Date.now() + RANGE_DAYS[req.query.range] * 24 * 60 * 60 * 1000);
  }
  const location = str(req.query.location);
  if (location) filter.location = { $regex: escapeRegex(location), $options: 'i' };

  const events = await Event.find(filter)
    .populate('host', 'username profilePicture')
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .lean();

  res.status(200).json({
    success: true,
    data: events.map((e) => ({
      ...e,
      attendeesCount: e.attendees.length,
      isGoing: e.attendees.some((a) => idOf(a) === userId),
      isHost: idOf(e.host) === userId,
      isInvited: (e.invited || []).some((a) => idOf(a) === userId),
      attendees: undefined,
      invited: undefined,
      coverKey: undefined,
      reminderSentAt: undefined,
    })),
  });
});

/* ======================================================
   DETAIL
====================================================== */
exports.getEventById = catchAsync(async (req, res) => {
  const userId = req.user.id;
  if (!mongoose.isValidObjectId(req.params.eventId)) return notFound(res);

  const event = await Event.findById(req.params.eventId)
    .populate('host', 'username profilePicture')
    .populate('attendees', 'username profilePicture')
    .lean();
  if (!event) return notFound(res);

  const blocked = new Set((await graph.getBlockedEitherWayIds(userId)).map(String));
  if (blocked.has(idOf(event.host))) return notFound(res);

  const isHost = idOf(event.host) === userId;
  res.status(200).json({
    success: true,
    data: {
      ...event,
      coverKey: undefined,
      reminderSentAt: undefined,
      invited: undefined,
      attendees: event.attendees.filter((a) => !blocked.has(idOf(a))),
      attendeesCount: event.attendees.length,
      invitedCount: isHost ? (event.invited || []).length : undefined,
      isGoing: event.attendees.some((a) => idOf(a) === userId),
      isInvited: (event.invited || []).some((a) => idOf(a) === userId),
      isHost,
      isPast: new Date(event.date).getTime() < Date.now() - UPCOMING_GRACE_MS,
    },
  });
});

/* ======================================================
   EDIT
====================================================== */
exports.updateEvent = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const event = await loadEvent(req.params.eventId);
  if (!event) return notFound(res);
  if (idOf(event.host) !== userId) {
    return res.status(403).json({ success: false, message: 'Only the host can edit the event' });
  }

  const { name, description, date, location, coverImageKey } = req.body || {};
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) return bad(res, 'Event name is required');
    event.name = name.trim();
  }
  if (description !== undefined) event.description = str(description);
  if (location !== undefined) event.location = str(location);
  if (date !== undefined) {
    const when = parseDate(date);
    if (!when) return bad(res, 'A valid date is required');
    if (when.getTime() !== event.date.getTime()) {
      event.date = when;
      event.reminderSentAt = null; // remind again for the new time
    }
  }
  let oldCoverKey = null;
  if (coverImageKey !== undefined) {
    oldCoverKey = event.coverKey;
    const cover = coverImageKey ? await coverFromKey(coverImageKey, userId) : null;
    event.coverImage = cover?.url || null;
    event.coverKey = cover?.key || null;
  }

  await event.save();
  if (oldCoverKey && oldCoverKey !== event.coverKey) await deleteS3Keys([oldCoverKey]);

  req.params.eventId = String(event._id);
  return exports.getEventById(req, res);
});

/* ======================================================
   DELETE
====================================================== */
exports.deleteEvent = catchAsync(async (req, res) => {
  const event = await loadEvent(req.params.eventId);
  if (!event) return notFound(res);
  if (idOf(event.host) !== req.user.id) {
    return res.status(403).json({ success: false, message: 'Only the host can delete the event' });
  }
  await deleteS3Keys([event.coverKey]);
  await Event.deleteOne({ _id: event._id });
  res.status(200).json({ success: true, message: 'Event deleted' });
});

/* ======================================================
   RSVP
====================================================== */
exports.toggleRsvp = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const event = await loadEvent(req.params.eventId);
  if (!event) return notFound(res);

  const isGoing = event.attendees.some((a) => idOf(a) === userId);
  if (isGoing && idOf(event.host) === userId) return bad(res, "You're hosting, so you're always going");
  if (!isGoing && (await graph.isBlockedEitherWay(userId, idOf(event.host)))) return notFound(res);

  if (isGoing) event.attendees.pull(userId);
  else event.attendees.push(userId);
  await event.save();

  res.status(200).json({
    success: true,
    data: { isGoing: !isGoing, attendeesCount: event.attendees.length },
  });
});

/* ======================================================
   INVITE
====================================================== */
exports.inviteToEvent = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const event = await loadEvent(req.params.eventId);
  if (!event) return notFound(res);

  const isHost = idOf(event.host) === userId;
  if (!isHost && !event.attendees.some((a) => idOf(a) === userId)) {
    return res.status(403).json({ success: false, message: 'Only people going can invite others' });
  }

  const raw = req.body?.userIds;
  if (!Array.isArray(raw) || !raw.length) return bad(res, 'Choose who to invite');
  const ids = [...new Set(raw.map(String))].filter((id) => id !== userId);
  if (ids.length > MAX_INVITES) return bad(res, `You can invite up to ${MAX_INVITES} people at a time`);
  if (!ids.every((id) => mongoose.isValidObjectId(id))) return bad(res, 'Invalid user id');

  const exists = await User.find({ _id: { $in: ids } }).select('_id').lean();
  if (exists.length !== ids.length) return bad(res, 'Some of these people no longer exist');

  const blocked = new Set((await graph.getBlockedEitherWayIds(userId)).map(String));
  for (const id of ids) {
    const connected =
      !blocked.has(id) && ((await graph.isFollowing(userId, id)) || (await graph.isFollowing(id, userId)));
    if (!connected) {
      return res.status(403).json({ success: false, message: 'You can only invite people you follow or who follow you' });
    }
  }

  const already = new Set([...event.attendees, ...(event.invited || [])].map(idOf));
  const fresh = ids.filter((id) => !already.has(id));
  if (fresh.length) {
    event.invited.push(...fresh);
    await event.save();
  }

  for (const recipient of fresh) {
    notificationService
      .createNotification({
        recipient,
        sender: userId,
        type: 'event_invite',
        event: event._id,
        message: `invited you to ${event.name}`,
      })
      .catch((err) => logger.warn(`event_invite notification failed: ${err.message}`));
  }

  res.status(200).json({ success: true, data: { invited: fresh.length, skipped: ids.length - fresh.length } });
});
