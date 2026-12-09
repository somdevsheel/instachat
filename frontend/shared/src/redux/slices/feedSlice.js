import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { getFeed, likePost } from '../../api/Posts.api';

const PAGE_SIZE = 10;

const normalize = (post) => ({
  ...post,
  isLiked: post.isLiked ?? false,
  likesCount: post.likesCount ?? 0,
});

/* =========================
   FETCH FEED (FIRST PAGE)
   Pass a filter ('for_you' | 'following' | 'close_friends') to switch
   tabs; omit it to refresh whichever tab is showing.
========================= */
export const fetchFeed = createAsyncThunk(
  'feed/fetchFeed',
  async (filter, { getState, rejectWithValue }) => {
    const activeFilter =
      typeof filter === 'string' ? filter : getState().feed?.filter || 'for_you';
    try {
      const res = await getFeed({ filter: activeFilter, limit: PAGE_SIZE });

      // backend returns: { success, data, nextCursor, hasMore }
      if (!res?.success) {
        throw new Error('Invalid feed response');
      }

      return {
        filter: activeFilter,
        posts: res.data || [],
        nextCursor: res.nextCursor ?? null,
        hasMore: !!res.hasMore,
      };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || 'Failed to load feed'
      );
    }
  }
);

/* =========================
   FETCH NEXT PAGE
   Safe to call on every scroll event: it no-ops while a request is in
   flight or when there is nothing more to load.
========================= */
export const fetchMoreFeed = createAsyncThunk(
  'feed/fetchMoreFeed',
  async (_, { getState, rejectWithValue }) => {
    const { filter, nextCursor } = getState().feed;
    try {
      const res = await getFeed({ filter, before: nextCursor, limit: PAGE_SIZE });
      if (!res?.success) {
        throw new Error('Invalid feed response');
      }
      return {
        filter,
        posts: res.data || [],
        nextCursor: res.nextCursor ?? null,
        hasMore: !!res.hasMore,
      };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || 'Failed to load more posts'
      );
    }
  },
  {
    condition: (_, { getState }) => {
      const { loading, loadingMore, hasMore, nextCursor } = getState().feed;
      return !loading && !loadingMore && hasMore && !!nextCursor;
    },
  }
);

/* =========================
   LIKE / UNLIKE POST
========================= */
export const toggleLike = createAsyncThunk(
  'feed/toggleLike',
  async (postId, { rejectWithValue }) => {
    try {
      if (!postId) {
        throw new Error('Post ID is required');
      }

      const res = await likePost(postId);

      // backend returns: { success, data: { liked, likesCount } }
      if (!res?.success) {
        throw new Error('Like failed');
      }

      return {
        postId,
        liked: res.data.liked,
        likesCount: res.data.likesCount,
      };
    } catch (err) {
      return rejectWithValue(
        err?.response?.data?.message || err.message || 'Failed to like post'
      );
    }
  }
);

/* =========================
   SLICE
========================= */
const feedSlice = createSlice({
  name: 'feed',

  initialState: {
    posts: [],
    filter: 'for_you',
    loading: false,
    loadingMore: false,
    nextCursor: null,
    hasMore: false,
    error: null,
    loadMoreError: null,
  },

  reducers: {
    clearFeed: (state) => {
      state.posts = [];
      state.loading = false;
      state.loadingMore = false;
      state.nextCursor = null;
      state.hasMore = false;
      state.error = null;
      state.loadMoreError = null;
    },
  },

  extraReducers: (builder) => {
    builder
      /* ================= FETCH FEED ================= */
      .addCase(fetchFeed.pending, (state, action) => {
        state.loading = true;
        state.error = null;
        state.loadMoreError = null;
        if (typeof action.meta.arg === 'string') state.filter = action.meta.arg;
      })

      .addCase(fetchFeed.fulfilled, (state, action) => {
        // A slower response for a tab the user already left is dropped.
        if (action.payload.filter !== state.filter) return;
        state.loading = false;
        state.posts = action.payload.posts.map(normalize);
        state.nextCursor = action.payload.nextCursor;
        state.hasMore = action.payload.hasMore;
      })

      .addCase(fetchFeed.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })

      /* ================= LOAD MORE ================= */
      .addCase(fetchMoreFeed.pending, (state) => {
        state.loadingMore = true;
        state.loadMoreError = null;
      })

      .addCase(fetchMoreFeed.fulfilled, (state, action) => {
        state.loadingMore = false;
        if (action.payload.filter !== state.filter) return;
        const have = new Set(state.posts.map((p) => p._id));
        for (const post of action.payload.posts) {
          if (!have.has(post._id)) state.posts.push(normalize(post));
        }
        state.nextCursor = action.payload.nextCursor;
        state.hasMore = action.payload.hasMore;
      })

      .addCase(fetchMoreFeed.rejected, (state, action) => {
        state.loadingMore = false;
        state.loadMoreError = action.payload;
      })

      /* ================= LIKE POST ================= */
      // Optimistic: flip at once, put it back if the request fails.
      .addCase(toggleLike.pending, (state, action) => {
        const item = state.posts.find((x) => x._id === action.meta.arg);
        if (!item) return;
        item._likeBefore = { isLiked: !!item.isLiked, likesCount: item.likesCount || 0 };
        item.isLiked = !item.isLiked;
        item.likesCount = Math.max(0, (item.likesCount || 0) + (item.isLiked ? 1 : -1));
      })

      .addCase(toggleLike.fulfilled, (state, action) => {
        const { postId, liked, likesCount } = action.payload;

        const post = state.posts.find(p => p._id === postId);
        if (!post) return;

        delete post._likeBefore;
        post.isLiked = liked;
        post.likesCount = likesCount;
      })

      .addCase(toggleLike.rejected, (state, action) => {
        state.error = action.payload;
        const post = state.posts.find((p) => p._id === action.meta.arg);
        if (post?._likeBefore) {
          post.isLiked = post._likeBefore.isLiked;
          post.likesCount = post._likeBefore.likesCount;
          delete post._likeBefore;
        }
      });
  },
});

export const { clearFeed } = feedSlice.actions;
export default feedSlice.reducer;
