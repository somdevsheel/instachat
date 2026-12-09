import { describe, it, expect, vi, beforeEach } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

vi.mock('../api/Posts.api', () => ({ getFeed: vi.fn(), likePost: vi.fn() }));

import { getFeed, likePost } from '../api/Posts.api';
import feedReducer, { fetchFeed, fetchMoreFeed, toggleLike } from '../redux/slices/feedSlice';

const makeStore = () => configureStore({ reducer: { feed: feedReducer } });
const page = (ids, nextCursor = null) => ({
  success: true,
  data: ids.map((id) => ({ _id: id })),
  nextCursor,
  hasMore: !!nextCursor,
});

describe('feed slice', () => {
  let store;
  beforeEach(() => {
    store = makeStore();
    vi.mocked(getFeed).mockReset();
  });

  it('loads the first page and normalizes posts', async () => {
    getFeed.mockResolvedValueOnce(page(['a', 'b'], 'cur1'));
    await store.dispatch(fetchFeed());

    const s = store.getState().feed;
    expect(getFeed).toHaveBeenCalledWith({ filter: 'for_you', limit: 10 });
    expect(s.posts.map((p) => p._id)).toEqual(['a', 'b']);
    expect(s.posts[0]).toMatchObject({ isLiked: false, likesCount: 0 });
    expect(s).toMatchObject({ nextCursor: 'cur1', hasMore: true, loading: false });
  });

  it('loads more with the cursor, appends, and skips posts already shown', async () => {
    getFeed.mockResolvedValueOnce(page(['a', 'b'], 'cur1'));
    await store.dispatch(fetchFeed());
    getFeed.mockResolvedValueOnce(page(['b', 'c']));
    await store.dispatch(fetchMoreFeed());

    expect(getFeed).toHaveBeenLastCalledWith({ filter: 'for_you', before: 'cur1', limit: 10 });
    const s = store.getState().feed;
    expect(s.posts.map((p) => p._id)).toEqual(['a', 'b', 'c']);
    expect(s.hasMore).toBe(false);
  });

  it('does not request another page when there is none', async () => {
    getFeed.mockResolvedValueOnce(page(['a']));
    await store.dispatch(fetchFeed());
    await store.dispatch(fetchMoreFeed());
    expect(getFeed).toHaveBeenCalledTimes(1);
  });

  it('drops a slow response for a tab the user already left', async () => {
    let resolveForYou;
    getFeed.mockImplementationOnce(() => new Promise((r) => (resolveForYou = r)));
    getFeed.mockResolvedValueOnce(page(['f1']));

    const first = store.dispatch(fetchFeed('for_you'));
    await store.dispatch(fetchFeed('following'));
    resolveForYou(page(['y1']));
    await first;

    const s = store.getState().feed;
    expect(s.filter).toBe('following');
    expect(s.posts.map((p) => p._id)).toEqual(['f1']);
  });

  it('keeps the error message when loading fails', async () => {
    getFeed.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
    await store.dispatch(fetchFeed());
    expect(store.getState().feed).toMatchObject({ loading: false, error: 'Server down' });
  });

  it('applies the server like state to the post', async () => {
    getFeed.mockResolvedValueOnce(page(['a']));
    await store.dispatch(fetchFeed());
    likePost.mockResolvedValueOnce({ success: true, data: { liked: true, likesCount: 5 } });
    await store.dispatch(toggleLike('a'));
    expect(store.getState().feed.posts[0]).toMatchObject({ isLiked: true, likesCount: 5 });
  });

  it('flips the like at once and undoes it if the request fails', async () => {
    getFeed.mockResolvedValueOnce({ success: true, data: [{ _id: 'a', isLiked: false, likesCount: 2 }] });
    await store.dispatch(fetchFeed());
    let reject;
    likePost.mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
    const pending = store.dispatch(toggleLike('a'));
    expect(store.getState().feed.posts[0]).toMatchObject({ isLiked: true, likesCount: 3 });
    reject(new Error('offline'));
    await pending;
    expect(store.getState().feed.posts[0]).toMatchObject({ isLiked: false, likesCount: 2 });
    expect(store.getState().feed.posts[0]._likeBefore).toBeUndefined();
  });
});
