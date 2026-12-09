import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../platform', () => ({ AUTH_MODE: 'cookie', DEFAULT_API_URL: 'http://api.test' }));
vi.mock('../utils/deviceId', () => ({ getDeviceId: async () => null }));

import api from '../services/api';
import { setOnline, isOnline, whenOnline } from '../services/connectivity';

// Every request "reaches the server" through this adapter.
const sent = [];
let failNext = 0;
beforeEach(() => {
  sent.length = 0;
  failNext = 0;
  setOnline(true);
  api.defaults.adapter = async (config) => {
    sent.push(`${config.method} ${config.url}`);
    if (failNext > 0) {
      failNext -= 1;
      const err = new Error('Network Error');
      err.config = config;
      err.code = 'ERR_NETWORK';
      throw err;
    }
    return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
  };
});
afterEach(() => {
  vi.useRealTimers();
  setOnline(true);
});

describe('connectivity + API client', () => {
  it('holds a like while offline and sends it once on reconnect', async () => {
    setOnline(false);
    const req = api.put('/feed/posts/p1/like', null, { holdWhenOffline: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(sent).toEqual([]);
    setOnline(true);
    await expect(req).resolves.toMatchObject({ data: { ok: true } });
    expect(sent).toEqual(['put /feed/posts/p1/like']);
  });

  it('fails other requests at once while offline', async () => {
    setOnline(false);
    await expect(api.get('/feed')).rejects.toMatchObject({ code: 'OFFLINE' });
    expect(sent).toEqual([]);
  });

  it('retries a read once after a network blip, never a write', async () => {
    failNext = 1;
    await expect(api.get('/feed')).resolves.toBeTruthy();
    expect(sent).toEqual(['get /feed', 'get /feed']);

    sent.length = 0;
    failNext = 1;
    await expect(api.post('/feed/posts', {})).rejects.toBeTruthy();
    expect(sent).toEqual(['post /feed/posts']);
  });

  it('whenOnline gives up after its timeout', async () => {
    vi.useFakeTimers();
    setOnline(false);
    const p = whenOnline(1000);
    vi.advanceTimersByTime(1001);
    await expect(p).rejects.toMatchObject({ code: 'OFFLINE' });
    expect(isOnline()).toBe(false);
  });
});
