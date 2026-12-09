import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

import api from '../services/api';
import chatReducer, {
  fetchMessages,
  sendMessage,
  reactToMessage,
  messageReactionUpdated,
  messageDeleted,
  scheduleUnsend,
} from '../redux/slices/chatSlice';

const makeStore = () => configureStore({ reducer: { chat: chatReducer } });
const msg = (id) => store.getState().chat.messages.find((m) => m._id === id);
let store;

beforeEach(async () => {
  store = makeStore();
  vi.mocked(api.get).mockReset();
  vi.mocked(api.post).mockReset();
  vi.mocked(api.put).mockReset();
  api.get.mockResolvedValueOnce({
    data: {
      data: [
        { _id: 'm1', text: 'hi', reactions: [] },
        { _id: 'm2', text: 'yo', replyTo: { _id: 'm1', text: 'hi' } },
      ],
      nextCursor: null,
    },
  });
  await store.dispatch(fetchMessages('chat1'));
});

afterEach(() => vi.useRealTimers());

describe('chat slice: replies, reactions, unsend', () => {
  it('sends replyTo only when replying', async () => {
    api.post.mockResolvedValue({ data: { data: { _id: 'm3' } } });
    await store.dispatch(sendMessage({ chatId: 'chat1', receiverId: 'u2', text: 'a' }));
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('replyTo');
    await store.dispatch(sendMessage({ chatId: 'chat1', receiverId: 'u2', text: 'b', replyTo: 'm1' }));
    expect(api.post.mock.calls[1][1].replyTo).toBe('m1');
  });

  it('stores reactions from the API and from the socket', async () => {
    api.put.mockResolvedValue({ data: { data: { messageId: 'm1', reactions: [{ user: 'me', emoji: '❤️' }] } } });
    await store.dispatch(reactToMessage({ messageId: 'm1', emoji: '❤️' }));
    expect(api.put).toHaveBeenCalledWith('/chats/message/m1/reaction', { emoji: '❤️' });
    expect(msg('m1').reactions).toEqual([{ user: 'me', emoji: '❤️' }]);

    store.dispatch(messageReactionUpdated({ messageId: 'm1', reactions: [] }));
    expect(msg('m1').reactions).toEqual([]);
  });

  it('an unsent message shows as unavailable in replies quoting it', () => {
    store.dispatch(messageDeleted({ messageId: 'm1', mode: 'everyone' }));
    expect(msg('m1').deletedForEveryone).toBe(true);
    expect(msg('m2').replyTo.deletedForEveryone).toBe(true);
  });

  it('unsend hides the message and can be undone before the server is called', () => {
    vi.useFakeTimers();
    const undo = scheduleUnsend(store.dispatch, 'm1', 5000);
    expect(msg('m1').pendingUnsend).toBe(true);
    vi.advanceTimersByTime(4000);
    expect(undo()).toBe(true);
    expect(msg('m1').pendingUnsend).toBeUndefined();
    vi.advanceTimersByTime(5000);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('unsend goes through after the undo window', async () => {
    vi.useFakeTimers();
    api.post.mockResolvedValue({ data: { success: true } });
    const undo = scheduleUnsend(store.dispatch, 'm1', 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.post).toHaveBeenCalledWith('/chats/message/m1/delete', { mode: 'everyone' });
    expect(undo()).toBe(false);
    expect(msg('m1').deletedForEveryone).toBe(true);
    expect(msg('m1').pendingUnsend).toBeUndefined();
  });

  it('a failed unsend shows the message again', async () => {
    vi.useFakeTimers();
    api.post.mockRejectedValue({ response: { data: { message: 'nope' } } });
    scheduleUnsend(store.dispatch, 'm1', 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(msg('m1').pendingUnsend).toBeUndefined();
    expect(msg('m1').deletedForEveryone).toBeUndefined();
  });
});
