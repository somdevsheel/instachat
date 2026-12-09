/**
 * ======================================================
 * ABUSIVE WORD FILTER
 * ======================================================
 * Masks blocked words in user text (comments and replies): "idiot" ->
 * "i****". Matching is whole-word and case-insensitive, allows common
 * suffixes (s, es, ed, er, ers, ing, y, ty) and simple character swaps
 * (@ -> a, 0 -> o, 1/! -> i, 3 -> e, $ -> s), so "1D10TS" is caught
 * but "Scunthorpe" and "classic" are not.
 *
 * Words: a modest built-in list plus MODERATION_BLOCKED_WORDS
 * (comma-separated). MODERATION_WORD_FILTER=off disables masking.
 */

const DEFAULT_WORDS = [
  'asshole',
  'bastard',
  'bitch',
  'cunt',
  'dickhead',
  'fag',
  'faggot',
  'fuck',
  'fucker',
  'motherfucker',
  'nigga',
  'nigger',
  'retard',
  'shit',
  'slut',
  'twat',
  'whore',
  'kys',
];

const LEET = { '@': 'a', 4: 'a', 0: 'o', 1: 'i', '!': 'i', 3: 'e', $: 's', 5: 's', 7: 't' };

const normalizeChar = (c) => LEET[c] || c.toLowerCase();

let cache = { source: null, words: null };

const blockedWords = () => {
  const source = process.env.MODERATION_BLOCKED_WORDS || '';
  if (cache.source === source && cache.words) return cache.words;
  const extra = source
    .split(',')
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
  cache = { source, words: new Set([...DEFAULT_WORDS, ...extra]) };
  return cache.words;
};

const enabled = () => String(process.env.MODERATION_WORD_FILTER || 'on').toLowerCase() !== 'off';

/** True if one token (already normalized) is a blocked word or a suffixed form of one. */
const isBlockedToken = (token, words) => {
  if (words.has(token)) return true;
  for (const suffix of ['ers', 'ing', 'ty', 'es', 'ed', 'er', 's', 'y']) {
    if (token.length > suffix.length + 2 && token.endsWith(suffix)) {
      if (words.has(token.slice(0, -suffix.length))) return true;
    }
  }
  return false;
};

/**
 * Masks blocked words. Returns { text, flagged, matches }: flagged is
 * true when anything was masked; matches lists the words found.
 */
const filterText = (text) => {
  if (typeof text !== 'string' || !text || !enabled()) {
    return { text, flagged: false, matches: [] };
  }
  const words = blockedWords();
  const matches = [];
  // Tokens: runs of letters, digits and the substitution characters.
  const out = text.replace(/[\p{L}\p{N}@$!]+/gu, (token) => {
    // Leading/trailing "!" are punctuation, not letter swaps.
    const [, lead, core, trail] = token.match(/^(!*)(.*?)(!*)$/su);
    if (!core) return token;
    const normalized = Array.from(core).map(normalizeChar).join('');
    if (!isBlockedToken(normalized, words)) return token;
    matches.push(normalized);
    const chars = Array.from(core);
    return lead + chars[0] + '*'.repeat(chars.length - 1) + trail;
  });
  return { text: out, flagged: matches.length > 0, matches };
};

module.exports = { filterText, isBlockedToken, DEFAULT_WORDS };
