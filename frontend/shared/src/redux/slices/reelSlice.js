import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import {
  getReelsFeed,
  likeReel,
  deleteReel as deleteReelApi,
  incrementReelView,
} from '../../api/reels.api';

/**
 * ======================================================
 * FETCH REELS FEED
 * ======================================================
 */
const PAGE_SIZE = 10;

const normalizeReel = (reel) => ({
  ...reel,
  isLiked: reel.isLiked ?? false,
  likesCount: reel.likesCount ?? 0,
  user: {
    ...reel.user,
    isFollowing: reel.user?.isFollowing ?? false,
  },
});

/** First page (initial load, pull to refresh). Args are ignored. */
export const fetchReels = createAsyncThunk(
  'reels/fetchReels',
  async (_arg, { rejectWithValue }) => {
    try {
      const res = await getReelsFeed({ limit: PAGE_SIZE });

      if (!res?.success) {
        throw new Error('Invalid reels response');
      }

      return {
        reels: res.data || [],
        nextCursor: res.nextCursor ?? null,
        hasMore: !!res.hasMore,
      };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || 'Failed to load reels'
      );
    }
  }
);

/** Next page, older than the last reel loaded. No-op when there isn't one. */
export const fetchMoreReels = createAsyncThunk(
  'reels/fetchMoreReels',
  async (_, { getState, rejectWithValue }) => {
    try {
      const res = await getReelsFeed({ before: getState().reels.nextCursor, limit: PAGE_SIZE });
      if (!res?.success) {
        throw new Error('Invalid reels response');
      }
      return {
        reels: res.data || [],
        nextCursor: res.nextCursor ?? null,
        hasMore: !!res.hasMore,
      };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || 'Failed to load more reels'
      );
    }
  },
  {
    condition: (_, { getState }) => {
      const { loading, loadingMore, hasMore, nextCursor } = getState().reels;
      return !loading && !loadingMore && hasMore && !!nextCursor;
    },
  }
);

/**
 * ======================================================
 * LIKE / UNLIKE REEL
 * ======================================================
 */
export const toggleReelLike = createAsyncThunk(
  'reels/toggleLike',
  async (reelId, { rejectWithValue }) => {
    try {
      if (!reelId) {
        throw new Error('Reel ID is required');
      }

      const res = await likeReel(reelId);

      if (!res?.success) {
        throw new Error('Like failed');
      }

      return {
        reelId,
        liked: res.data.liked,
        likesCount: res.data.likesCount,
      };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || err.message || 'Failed to like reel'
      );
    }
  }
);

/**
 * ======================================================
 * INCREMENT VIEW COUNT
 * ======================================================
 */
export const trackReelView = createAsyncThunk(
  'reels/trackView',
  async (reelId, { rejectWithValue }) => {
    try {
      if (!reelId) return;

      const res = await incrementReelView(reelId);

      return {
        reelId,
        viewsCount: res.data?.viewsCount,
      };
    } catch (err) {
      // Silent fail for view tracking
      return rejectWithValue('View tracking failed');
    }
  }
);

/**
 * ======================================================
 * DELETE REEL
 * ======================================================
 */
export const deleteReel = createAsyncThunk(
  'reels/deleteReel',
  async (reelId, { rejectWithValue }) => {
    try {
      if (!reelId) {
        throw new Error('Reel ID is required');
      }

      const res = await deleteReelApi(reelId);

      if (!res?.success) {
        throw new Error('Delete failed');
      }

      return { reelId };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || 'Failed to delete reel'
      );
    }
  }
);

/**
 * ======================================================
 * SLICE
 * ======================================================
 */
const reelSlice = createSlice({
  name: 'reels',

  initialState: {
    reels: [],
    loading: false,
    error: null,
    currentIndex: 0,
    loadingMore: false,
    nextCursor: null,
    hasMore: false,
  },

  reducers: {
    clearReels: (state) => {
      state.reels = [];
      state.loading = false;
      state.error = null;
      state.currentIndex = 0;
      state.loadingMore = false;
      state.nextCursor = null;
      state.hasMore = false;
    },

    setCurrentIndex: (state, action) => {
      state.currentIndex = action.payload;
    },

    addNewReel: (state, action) => {
      // Add new reel at the beginning. If it's already in the list
      // (e.g. deep-linking to a reel already present in the feed),
      // move it to the front instead of duplicating it.
      const rest = state.reels.filter((r) => r._id !== action.payload._id);
      state.reels = [action.payload, ...rest];
    },

    // ⭐ NEW: Update follow status for a user across all reels
    updateUserFollowStatus: (state, action) => {
      const { userId, following } = action.payload;
      
      // Update all reels from this user
      state.reels.forEach((reel) => {
        if (reel.user?._id === userId) {
          reel.user.isFollowing = following;
        }
      });
    },

    // Socket: update like from another device
    updateReelLikeFromSocket: (state, action) => {
      const { reelId, liked, likesCount } = action.payload;
      const reel = state.reels.find((r) => r._id === reelId);
      if (reel) {
        reel.isLiked = liked;
        reel.likesCount = likesCount;
      }
    },

    // Socket: remove deleted reel
    removeReelFromSocket: (state, action) => {
      const { reelId } = action.payload;
      state.reels = state.reels.filter((r) => r._id !== reelId);
    },
  },

  extraReducers: (builder) => {
    builder
      /* ================= FETCH REELS ================= */
      .addCase(fetchReels.pending, (state) => {
        state.loading = true;
        state.error = null;
      })

      .addCase(fetchReels.fulfilled, (state, action) => {
        state.loading = false;
        state.reels = action.payload.reels.map(normalizeReel);
        state.nextCursor = action.payload.nextCursor;
        state.hasMore = action.payload.hasMore;
      })

      .addCase(fetchReels.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })

      .addCase(fetchMoreReels.pending, (state) => {
        state.loadingMore = true;
      })

      .addCase(fetchMoreReels.fulfilled, (state, action) => {
        state.loadingMore = false;
        // A reel can already be in the list (e.g. one pinned to the front
        // after opening it from a profile); don't show it twice.
        const existingIds = new Set(state.reels.map((r) => r._id));
        const fresh = action.payload.reels.map(normalizeReel).filter((r) => !existingIds.has(r._id));
        state.reels.push(...fresh);
        state.nextCursor = action.payload.nextCursor;
        state.hasMore = action.payload.hasMore;
      })

      .addCase(fetchMoreReels.rejected, (state) => {
        state.loadingMore = false;
      })

      /* ================= LIKE REEL ================= */
      // Optimistic: flip at once, put it back if the request fails.
      .addCase(toggleReelLike.pending, (state, action) => {
        const item = state.reels.find((x) => x._id === action.meta.arg);
        if (!item) return;
        item._likeBefore = { isLiked: !!item.isLiked, likesCount: item.likesCount || 0 };
        item.isLiked = !item.isLiked;
        item.likesCount = Math.max(0, (item.likesCount || 0) + (item.isLiked ? 1 : -1));
      })

      .addCase(toggleReelLike.fulfilled, (state, action) => {
        const { reelId, liked, likesCount } = action.payload;
        const reel = state.reels.find((r) => r._id === reelId);
        if (reel) {
          delete reel._likeBefore;
          reel.isLiked = liked;
          reel.likesCount = likesCount;
        }
      })

      .addCase(toggleReelLike.rejected, (state, action) => {
        state.error = action.payload;
        const reel = state.reels.find((r) => r._id === action.meta.arg);
        if (reel?._likeBefore) {
          reel.isLiked = reel._likeBefore.isLiked;
          reel.likesCount = reel._likeBefore.likesCount;
          delete reel._likeBefore;
        }
      })

      /* ================= VIEW TRACKING ================= */
      .addCase(trackReelView.fulfilled, (state, action) => {
        const { reelId, viewsCount } = action.payload;
        if (viewsCount !== undefined) {
          const reel = state.reels.find((r) => r._id === reelId);
          if (reel) {
            reel.viewsCount = viewsCount;
          }
        }
      })

      /* ================= DELETE REEL ================= */
      .addCase(deleteReel.fulfilled, (state, action) => {
        const { reelId } = action.payload;
        state.reels = state.reels.filter((r) => r._id !== reelId);
      })

      .addCase(deleteReel.rejected, (state, action) => {
        state.error = action.payload;
      });
  },
});

export const {
  clearReels,
  setCurrentIndex,
  addNewReel,
  updateUserFollowStatus,
  updateReelLikeFromSocket,
  removeReelFromSocket,
} = reelSlice.actions;

export default reelSlice.reducer;