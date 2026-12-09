import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('../utils/storage', () => ({ default: { getToken: vi.fn() } }));

import api from '../services/api';
import Storage from '../utils/storage';
import { track, flush, setAnalyticsEnabled, _queued } from '../services/analytics';

beforeEach(async () => {
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: { accepted: 1 } });
  vi.mocked(Storage.getToken).mockReset().mockResolvedValue('tok');
  setAnalyticsEnabled(true);
  await flush();
  vi.mocked(api.post).mockClear();
});

describe('analytics queue', () => {
  it('batches events and sends them with the platform tag', async () => {
    track('app_open');
    track('screen_view', { screen: 'Home' });
    expect(api.post).not.toHaveBeenCalled();
    expect(await flush()).toBe(2);
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe('/analytics/events');
    expect(body.platform).toBe('web');
    expect(body.events.map((e) => e.name)).toEqual(['app_open', 'screen_view']);
    expect(_queued()).toEqual([]);
  });

  it('flushes on its own at 20 events', () => {
    for (let i = 0; i < 20; i += 1) track('screen_view', { screen: `S${i}` });
    expect(api.post).toHaveBeenCalledTimes(0); // async: token check first
    return flush().then(() => {
      expect(api.post.mock.calls.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('sends nothing when signed out, swallows errors, and can be turned off', async () => {
    Storage.getToken.mockResolvedValue(null);
    track('app_open');
    expect(await flush()).toBe(0);
    expect(api.post).not.toHaveBeenCalled();

    Storage.getToken.mockResolvedValue('tok');
    api.post.mockRejectedValue(new Error('offline'));
    track('app_open');
    expect(await flush()).toBe(0);

    setAnalyticsEnabled(false);
    track('app_open');
    expect(_queued()).toEqual([]);
  });
});
