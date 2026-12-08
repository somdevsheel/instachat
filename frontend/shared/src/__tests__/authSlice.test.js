import { describe, it, expect, vi, beforeEach } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

vi.mock('../utils/storage', () => ({
  default: {
    getToken: vi.fn(async () => 'old-token'),
    setToken: vi.fn(async () => {}),
    setRefreshToken: vi.fn(async () => {}),
    setUser: vi.fn(async () => {}),
    clearSession: vi.fn(async () => {}),
  },
}));
vi.mock('../services/api', () => ({ default: { post: vi.fn(() => Promise.resolve()), put: vi.fn() } }));
vi.mock('../api/Auth.api', () => ({ login: vi.fn(), register: vi.fn(), getMe: vi.fn(), verify2FA: vi.fn() }));
vi.mock('../services/socket', () => ({ initSocket: vi.fn(), disconnectSocket: vi.fn() }));
vi.mock('../utils/profileImageCache', () => ({ cacheProfileImage: vi.fn(async (url) => url) }));

import Storage from '../utils/storage';
import api from '../services/api';
import { login, verify2FA as verify2FAApi } from '../api/Auth.api';
import { initSocket, disconnectSocket } from '../services/socket';
import authReducer, { loginUser, verify2FA, logout } from '../redux/slices/authSlice';

const makeStore = () => configureStore({ reducer: { auth: authReducer } });
const user = { _id: 'u1', username: 'ana' };

describe('login flow', () => {
  let store;
  beforeEach(() => {
    store = makeStore();
    vi.clearAllMocks();
  });

  it('a normal login stores the tokens and user, then connects the socket', async () => {
    login.mockResolvedValueOnce({ token: 'access', refreshToken: 'refresh', user });
    await store.dispatch(loginUser({ email: 'a@b.c', password: 'pw' }));

    expect(Storage.clearSession).toHaveBeenCalled();
    expect(Storage.setToken).toHaveBeenCalledWith('access');
    expect(Storage.setRefreshToken).toHaveBeenCalledWith('refresh');
    expect(Storage.setUser).toHaveBeenCalledWith(user);
    expect(initSocket).toHaveBeenCalled();
    expect(store.getState().auth).toMatchObject({ isAuthenticated: true, user, loading: false });
  });

  it('when 2FA is required nothing is stored until the code is verified', async () => {
    login.mockResolvedValueOnce({ requires2FA: true, tempUserId: 't1', email: 'a@b.c' });
    await store.dispatch(loginUser({ email: 'a@b.c', password: 'pw' }));

    expect(Storage.setToken).not.toHaveBeenCalled();
    expect(store.getState().auth).toMatchObject({
      isAuthenticated: false,
      requires2FA: true,
      twoFactorTempUserId: 't1',
    });

    verify2FAApi.mockResolvedValueOnce({ token: 'access2', refreshToken: 'refresh2', user });
    await store.dispatch(verify2FA({ email: 'a@b.c', otp: '123456', tempUserId: 't1' }));

    expect(Storage.setToken).toHaveBeenCalledWith('access2');
    expect(Storage.setRefreshToken).toHaveBeenCalledWith('refresh2');
    expect(store.getState().auth).toMatchObject({ isAuthenticated: true, requires2FA: false });
  });

  it('a wrong password leaves the user logged out with the server message', async () => {
    login.mockRejectedValueOnce({ response: { data: { message: 'Invalid email or password' } } });
    const result = await store.dispatch(loginUser({ email: 'a@b.c', password: 'nope' }));

    expect(result.payload).toBe('Invalid email or password');
    expect(store.getState().auth.isAuthenticated).toBe(false);
    expect(Storage.setToken).not.toHaveBeenCalled();
  });

  it('a malformed login response is treated as a failure', async () => {
    login.mockResolvedValueOnce({ success: true });
    await store.dispatch(loginUser({ email: 'a@b.c', password: 'pw' }));
    expect(store.getState().auth.isAuthenticated).toBe(false);
    expect(Storage.setToken).not.toHaveBeenCalled();
  });

  it('logout ends the server session, clears storage and disconnects', async () => {
    login.mockResolvedValueOnce({ token: 'access', refreshToken: 'refresh', user });
    await store.dispatch(loginUser({ email: 'a@b.c', password: 'pw' }));

    store.dispatch(logout());
    await vi.waitFor(() => expect(Storage.clearSession).toHaveBeenCalledTimes(2));

    expect(api.post).toHaveBeenCalledWith('/auth/logout', null, {
      headers: { Authorization: 'Bearer old-token' },
    });
    expect(disconnectSocket).toHaveBeenCalled();
    expect(store.getState().auth).toMatchObject({ isAuthenticated: false, user: null });
  });
});
