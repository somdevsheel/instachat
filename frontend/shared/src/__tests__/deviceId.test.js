import { describe, it, expect, vi } from 'vitest';

const store = new Map();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k) => (store.has(k) ? store.get(k) : null),
    setItem: async (k, v) => {
      store.set(k, v);
    },
  },
}));

const { getDeviceId, newDeviceId } = await import('../utils/deviceId');

describe('deviceId', () => {
  it('makes 32-hex-character ids the server accepts', () => {
    const id = newDeviceId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(newDeviceId()).not.toBe(id);
  });

  it('creates one id per install and keeps it', async () => {
    const [a, b] = await Promise.all([getDeviceId(), getDeviceId()]);
    expect(a).toBe(b);
    expect(store.get('instachat.deviceId')).toBe(a);
    expect(await getDeviceId()).toBe(a);
  });
});
