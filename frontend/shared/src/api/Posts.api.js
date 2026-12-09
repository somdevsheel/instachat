import api from '../services/api';
import logger from '../utils/logger';

/* ======================================================
   FEED
====================================================== */
export const getFeed = async ({ filter, before, limit } = {}) => {
  try {
    const params = {};
    if (filter && filter !== 'for_you') params.filter = filter;
    if (before) params.before = before;
    if (limit) params.limit = limit;
    const res = await api.get('/feed', { params });
    if (!res?.data?.success) {
      throw new Error('Failed to fetch feed');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ getFeed error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/* ======================================================
   EXPLORE (ranked posts from people you don't follow)
====================================================== */
export const getExplore = async ({ before, limit } = {}) => {
  const params = {};
  if (before) params.before = before;
  if (limit) params.limit = limit;
  const res = await api.get('/feed/explore', { params });
  if (!res?.data?.success) throw new Error('Failed to load Explore');
  return res.data;
};

/* ======================================================
   HASHTAG PAGE (newest first; postsCount on the first page)
====================================================== */
export const getTagPosts = async (tag, { before, limit } = {}) => {
  const params = {};
  if (before) params.before = before;
  if (limit) params.limit = limit;
  const res = await api.get(`/feed/tags/${encodeURIComponent(tag)}`, { params });
  if (!res?.data?.success) throw new Error('Failed to load hashtag');
  return res.data;
};

/* ======================================================
   EDIT CAPTION (owner) / DELETE COMMENT (author or post owner)
====================================================== */
export const updatePost = async (postId, { caption }) => {
  const res = await api.patch(`/feed/posts/${postId}`, { caption });
  if (!res?.data?.success) throw new Error('Failed to update post');
  return res.data;
};

export const deleteComment = async (commentId) => {
  const res = await api.delete(`/feed/comments/${commentId}`);
  if (!res?.data?.success) throw new Error('Failed to delete comment');
  return res.data;
};

/* ======================================================
   CREATE POST
====================================================== */
export const createPost = async (payload) => {
  try {
    if (!payload) {
      throw new Error('Post payload is required');
    }
    const res = await api.post('/feed/posts', payload);
    if (!res?.data?.success) {
      throw new Error('Create post failed');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ createPost error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/* ======================================================
   LIKE / UNLIKE POST
====================================================== */
export const likePost = async (postId) => {
  try {
    if (!postId) {
      throw new Error('Post ID is required');
    }
    const res = await api.put(`/feed/posts/${postId}/like`, null, { holdWhenOffline: true });
    if (!res?.data?.success) {
      throw new Error('Like request failed');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ likePost error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/* ======================================================
   COMMENTS
====================================================== */
export const commentOnPost = async (postId, text) => {
  try {
    if (!postId || !text?.trim()) {
      throw new Error('Post ID and comment text are required');
    }
    const res = await api.post(
      `/feed/posts/${postId}/comments`,
      { text: text.trim() }
    );
    if (!res?.data?.success) {
      throw new Error('Failed to add comment');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ commentOnPost error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/* ======================================================
   GET POST BY ID
====================================================== */
export const getPostById = async (postId) => {
  try {
    if (!postId) {
      throw new Error('Post ID is required');
    }
    const res = await api.get(`/feed/posts/${postId}`);
    if (!res?.data?.success) {
      throw new Error('Failed to fetch post');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ getPostById error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/* ======================================================
   DELETE POST
====================================================== */
export const deletePost = async (postId) => {
  try {
    if (!postId) {
      throw new Error('Post ID is required');
    }
    const res = await api.delete(`/feed/posts/${postId}`);
    if (!res?.data?.success) {
      throw new Error('Failed to delete post');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ deletePost error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/* ======================================================
   SAVE / UNSAVE POST
====================================================== */
export const toggleSavePost = async (postId) => {
  try {
    if (!postId) {
      throw new Error('Post ID is required');
    }
    const res = await api.put(`/feed/posts/${postId}/save`, null, { holdWhenOffline: true });
    if (!res?.data?.success) {
      throw new Error('Save request failed');
    }
    return res.data;
  } catch (err) {
    logger.error('❌ toggleSavePost error:', err?.response?.data || err.message);
    throw err;
  }
};

export const sharePost = async (postId) => {
  try {
    if (!postId) {
      throw new Error('Post ID is required');
    }
    const res = await api.put(`/feed/posts/${postId}/share`);
    if (!res?.data?.success) {
      throw new Error('Share request failed');
    }
    return res.data;
  } catch (err) {
    logger.error('❌ sharePost error:', err?.response?.data || err.message);
    throw err;
  }
};

export const repostPost = async (postId, caption) => {
  try {
    if (!postId) {
      throw new Error('Post ID is required');
    }
    const res = await api.post(`/feed/posts/${postId}/repost`, { caption });
    if (!res?.data?.success) {
      throw new Error('Repost request failed');
    }
    return res.data;
  } catch (err) {
    logger.error('❌ repostPost error:', err?.response?.data || err.message);
    throw err;
  }
};

export const getSavedPosts = async () => {
  try {
    const res = await api.get('/feed/saved');
    if (!res?.data?.success) {
      throw new Error('Failed to fetch saved posts');
    }
    return res.data;
  } catch (err) {
    logger.error('❌ getSavedPosts error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   TRENDING HASHTAGS
====================================================== */
export const getTrending = async ({ limit } = {}) => {
  try {
    const res = await api.get('/feed/trending', { params: limit ? { limit } : {} });
    if (!res?.data?.success) {
      throw new Error('Failed to fetch trending hashtags');
    }
    return res.data;
  } catch (err) {
    logger.error('❌ getTrending error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   REELS (UNCHANGED – MULTIPART)
====================================================== */
export const getReelsFeed = async () => {
  try {
    const res = await api.get('/reels/feed');
    if (!res?.data?.success) {
      throw new Error('Failed to fetch reels');
    }
    return res.data;
  } catch (err) {
    logger.error(
      '❌ getReelsFeed error:',
      err?.response?.data || err.message
    );
    throw err;
  }
};

/**
 * One page of a user's posts, newest first: { data, nextCursor }.
 * Start from a profile's postsNextCursor (the profile carries page one).
 */
export const getUserPostsPage = async (userId, { before, limit = 24 } = {}) => {
  const params = { limit };
  if (before) params.before = before;
  const res = await api.get(`/feed/posts/user/${userId}`, { params });
  if (!res?.data?.success) throw new Error('Failed to load posts');
  return res.data;
};
