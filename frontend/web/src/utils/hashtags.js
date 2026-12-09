// Same pattern the API uses to pick hashtags out of captions
// (backend/src/utils/extractHashtags.js).
const HASHTAG = /#([a-zA-Z0-9_]{1,100})/g;

/**
 * Split text into plain parts and hashtag parts, in order:
 *   'hi #Sun' -> [{ text: 'hi ' }, { text: '#Sun', tag: 'sun' }]
 */
export const splitHashtags = (text) => {
  if (!text) return [];
  const parts = [];
  let last = 0;
  for (const m of String(text).matchAll(HASHTAG)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: m[0], tag: m[1].toLowerCase() });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
};
