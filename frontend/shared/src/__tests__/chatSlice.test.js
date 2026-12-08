import { describe, it, expect, vi, beforeEach } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

import api from '../services/api';
import chatReducer, { fetchMessages, fetchOlderMessages } from '../redux/slices/chatSlice';

const makeStore = () => configureStore({ reducer: { chat: chatReducer } });
const res = (ids, nextCursor = null) => ({
  data: { data: ids.map((id) => ({ _id: id })), nextCursor, hasMore: !!nextCursor },
});

describe('chat slice: message history', () => {
  let store;
  beforeEach(() => {
    store = makeStore();
    vi.mocked(api.get).mockReset();
  });

  it('loads the newest page, then prepends older pages', async () => {
    api.get.mockResolvedValueOnce(res(['m3', 'm4'], 'c1'));
    await store.dispatch(fetchMessages('chat1'));
    api.get.mockResolvedValueOnce(res(['m1', 'm2', 'm3']));
    await store.dispatch(fetchOlderMessages('chat1'));

    expect(api.get).toHaveBeenLastCalledWith('/chats/chat1', { params: { before: 'c1' } });
    const s = store.getState().chat;
    expect(s.messages.map((m) => m._id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(s.hasMoreMessages).toBe(false);
  });

  it('opening another chat clears the previous messages right away', async () => {
    api.get.mockResolvedValueOnce(res(['a1']));
    await store.dispatch(fetchMessages('chatA'));

    let resolveB;
    api.get.mockImplementationOnce(() => new Promise((r) => (resolveB = r)));
    const loading = store.dispatch(fetchMessages('chatB'));
    expect(store.getState().chat.messages).toEqual([]);
    resolveB(res(['b1']));
    await loading;
    expect(store.getState().chat.messages.map((m) => m._id)).toEqual(['b1']);
  });

  it('does not load older messages for a chat that is not open', async () => {
    api.get.mockResolvedValueOnce(res(['a1'], 'c1'));
    await store.dispatch(fetchMessages('chatA'));
    await store.dispatch(fetchOlderMessages('chatB'));
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
