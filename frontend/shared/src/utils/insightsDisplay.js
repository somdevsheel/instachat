/** Labels and formatting for creator insights (GET /users/me/insights). */

export const INSIGHT_PERIODS = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
];

export const INSIGHT_METRICS = [
  { key: 'profileViews', label: 'Profile visits' },
  { key: 'reelViews', label: 'Reel views' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'newFollowers', label: 'New followers' },
];

/** "+25%" against the previous period, "new" when that was 0, "–" when both are 0. */
export const changeLabel = (now, before) => {
  if (!before) return now ? 'new' : '–';
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct > 0 ? '+' : ''}${pct}%`;
};

/** 1234 -> "1,234"; 12345 -> "12K". */
export const formatCount = (n) =>
  new Intl.NumberFormat('en', { notation: (n || 0) >= 10000 ? 'compact' : 'standard' }).format(n || 0);
