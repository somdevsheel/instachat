import { describe, it, expect } from 'vitest';
import { changeLabel, formatCount, INSIGHT_METRICS } from '../utils/insightsDisplay';

describe('insights display', () => {
  it('describes the change against the previous period', () => {
    expect(changeLabel(15, 10)).toBe('+50%');
    expect(changeLabel(5, 10)).toBe('-50%');
    expect(changeLabel(10, 10)).toBe('0%');
    expect(changeLabel(3, 0)).toBe('new');
    expect(changeLabel(0, 0)).toBe('–');
  });

  it('formats counts compactly above 10k', () => {
    expect(formatCount(1234)).toBe('1,234');
    expect(formatCount(12345)).toBe('12K');
    expect(formatCount(undefined)).toBe('0');
  });

  it('lists the metrics the API returns', () => {
    expect(INSIGHT_METRICS.map((m) => m.key)).toEqual(['profileViews', 'reelViews', 'likes', 'comments', 'newFollowers']);
  });
});
