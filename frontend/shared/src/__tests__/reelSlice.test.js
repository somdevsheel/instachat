import { describe, it, expect, vi, beforeEach } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

vi.mock('../api/reels.api', () => ({
  getReelsFeed: vi.fn(),
  likeReel: vi.fn(),
  deleteReel: vi.fn(),
  incrementReelView: vi.fn(),
}));

import { getReelsFeed } from '../api/reels.api';
import reelReducer, { fetchReels, fetchMoreReels, addNewReel } from '../redux/slices/reelSlice';

const makeStore = () => configureStore({ reducer: { reels: reelReducer } });
const page = (ids, nextCursor = null) => ({
  success: true,
  data: ids.map((id) => ({ _id: id, user: { _id: 'u1' } })),
  nextCursor,
  hasMore: !!nextCursor,
});

describe('reel slice', () => {
  let store;
  beforeEach(() => {
    store = makeStore();
    vi.mocked(getReelsFeed).mockReset();
  });

  it('pages by cursor and never shows a reel twice', async () => {
    getReelsFeed.mockResolvedValueOnce(page(['r1', 'r2'], 'c1'));
    await store.dispatch(fetchReels());
    getReelsFeed.mockResolvedValueOnce(page(['r2', 'r3']));
    await store.dispatch(fetchMoreReels());

    expect(getReelsFeed).toHaveBeenLastCalledWith({ before: 'c1', limit: 10 });
    const s = store.getState().reels;
    expect(s.reels.map((r) => r._id)).toEqual(['r1', 'r2', 'r3']);
    expect(s.reels[0].user.isFollowing).toBe(false);
    expect(s).toMatchObject({ hasMore: false, nextCursor: null, loadingMore: false });
  });

  it('a refresh replaces the list', async () => {
    getReelsFeed.mockResolvedValueOnce(page(['r1'], 'c1'));
    await store.dispatch(fetchReels());
    getReelsFeed.mockResolvedValueOnce(page(['r9']));
    await store.dispatch(fetchReels({ page: 1, refresh: true }));
    expect(store.getState().reels.reels.map((r) => r._id)).toEqual(['r9']);
  });

  it('does nothing at the end of the feed', async () => {
    getReelsFeed.mockResolvedValueOnce(page(['r1']));
    await store.dispatch(fetchReels());
    await store.dispatch(fetchMoreReels());
    expect(getReelsFeed).toHaveBeenCalledTimes(1);
  });

  it('a newly uploaded reel goes to the front', async () => {
    getReelsFeed.mockResolvedValueOnce(page(['r1', 'r2']));
    await store.dispatch(fetchReels());
    store.dispatch(addNewReel({ _id: 'r2' }));
    expect(store.getState().reels.reels.map((r) => r._id)).toEqual(['r2', 'r1']);
  });
});
