/**
 * ======================================================
 * KEYSET PAGINATION CURSORS
 * ======================================================
 * A cursor is "<createdAt ms>_<document id>" of the last item a client
 * has. Paging on (createdAt, _id) instead of skip/offset means pages
 * never repeat or skip items when new ones are created, and the query
 * stays an index range scan however deep the user scrolls.
 * Clients treat the string as opaque.
 */
const encodeCursor = (doc) =>
  doc ? `${new Date(doc.createdAt).getTime()}_${doc._id}` : null;

/** Returns { createdAt, id } or null for anything malformed. */
const decodeCursor = (cursor) => {
  if (typeof cursor !== 'string') return null;
  const m = /^(\d{1,15})_([a-f\d]{24})$/i.exec(cursor);
  if (!m) return null;
  return { createdAt: new Date(Number(m[1])), id: m[2] };
};

/**
 * Mongo filter for items strictly older than the cursor, for a
 * { createdAt: -1, _id: -1 } sort.
 */
const olderThan = (cursor) => ({
  $or: [
    { createdAt: { $lt: cursor.createdAt } },
    { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
  ],
});

/** Clamp a ?limit= query value. */
const parseLimit = (raw, { def = 20, max = 50 } = {}) => {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return def;
  return Math.min(n, max);
};

module.exports = { encodeCursor, decodeCursor, olderThan, parseLimit };
