/**
 * "Your event starts soon": once per event, about an hour before it
 * starts, every attendee except the host gets an `event_reminder`
 * notification (and push, per their settings).
 *
 * Safe with several server processes: each event is claimed atomically
 * (reminderSentAt null → now) before anything is sent.
 *
 *   EVENT_REMINDERS=off   disable (e.g. on all but one worker, or in tests)
 */
const Event = require('../models/Event');
const notificationService = require('../services/notification.service');
const logger = require('../utils/logger');

const LEAD_MS = 60 * 60 * 1000; // remind an hour ahead
const EVERY_MS = 5 * 60 * 1000;
const BATCH = 50;

const sendDueReminders = async (now = new Date()) => {
  const due = await Event.find({
    reminderSentAt: null,
    date: { $gt: now, $lte: new Date(now.getTime() + LEAD_MS) },
  })
    .select('_id')
    .limit(BATCH)
    .lean();

  let sent = 0;
  for (const { _id } of due) {
    const event = await Event.findOneAndUpdate(
      { _id, reminderSentAt: null },
      { $set: { reminderSentAt: now } },
      { new: true }
    ).lean();
    if (!event) continue; // another process got it

    const minutes = Math.max(1, Math.round((new Date(event.date) - now) / 60000));
    const when = minutes >= 55 ? 'in an hour' : `in ${minutes} minutes`;
    for (const attendee of event.attendees) {
      if (String(attendee) === String(event.host)) continue;
      try {
        await notificationService.createNotification({
          recipient: attendee,
          sender: event.host,
          type: 'event_reminder',
          event: event._id,
          message: `${event.name} starts ${when}`,
        });
        sent += 1;
      } catch (err) {
        logger.warn(`event reminder failed: ${err.message}`);
      }
    }
  }
  return sent;
};

let timer = null;
const startEventReminders = () => {
  if (timer || process.env.EVENT_REMINDERS === 'off') return;
  const { jobRuns } = require('../utils/metrics');
  const tick = () =>
    sendDueReminders()
      .then(() => jobRuns.inc({ job: 'event_reminders', outcome: 'ok' }))
      .catch((err) => {
        jobRuns.inc({ job: 'event_reminders', outcome: 'error' });
        logger.warn(`event reminders: ${err.message}`);
      });
  timer = setInterval(tick, EVERY_MS);
  timer.unref();
  setTimeout(tick, 30 * 1000).unref();
};

const stopEventReminders = () => {
  if (timer) clearInterval(timer);
  timer = null;
};

module.exports = { sendDueReminders, startEventReminders, stopEventReminders, LEAD_MS };
