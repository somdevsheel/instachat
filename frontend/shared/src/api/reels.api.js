import api from '../services/api';
import logger from '../utils/logger';

/**
 * ======================================================
 * REELS API
 * ======================================================
 */

/* ======================================================
   GET PRESIGNED URL
====================================================== */
export const getReelPresignedUrl = async (mimeType, fileSizeMB) => {
  try {
    if (!mimeType) throw new Error('mimeType is required');

    const res = await api.post('/reels/presign', {
      mimeType,
      fileSizeMB,
    });

    if (!res?.data?.success) {
      throw new Error('Failed to get presigned URL');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ getReelPresignedUrl error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   UPLOAD VIDEO TO S3
====================================================== */
export const uploadVideoToS3 = async (uploadUrl, videoUri, mimeType) => {
  try {
    const response = await fetch(videoUri);
    const blob = await response.blob();

    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      body: blob,
      headers: {
        'Content-Type': mimeType,
      },
    });

    if (!uploadRes.ok) {
      throw new Error(`S3 upload failed: ${uploadRes.status}`);
    }

    return true;
  } catch (err) {
    logger.error('❌ uploadVideoToS3 error:', err.message);
    throw err;
  }
};

/* ======================================================
   CREATE REEL
====================================================== */
export const createReel = async (payload) => {
  try {
    if (!payload?.videoKey) {
      throw new Error('videoKey is required');
    }

    const res = await api.post('/reels', payload);

    if (!res?.data?.success) {
      throw new Error('Failed to create reel');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ createReel error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   GET REELS FEED
====================================================== */
/** One page of the reels feed; pass the previous page's nextCursor as `before`. */
/** Ranked reels from accounts you don't follow (Explore). */
export const getExploreReels = async ({ before, limit = 30 } = {}) => {
  const res = await api.get('/reels/explore', {
    params: { limit, ...(before ? { before } : {}) },
  });
  if (!res?.data?.success) throw new Error('Failed to load Explore reels');
  return res.data;
};

export const getReelsFeed = async ({ before, limit = 10 } = {}) => {
  try {
    const res = await api.get('/reels/feed', {
      params: { limit, ...(before ? { before } : {}) },
    });

    if (!res?.data?.success) {
      throw new Error('Failed to fetch reels');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ getReelsFeed error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   GET SINGLE REEL
====================================================== */
export const getReelById = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.get(`/reels/${reelId}`);

    if (!res?.data?.success) {
      throw new Error('Failed to fetch reel');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ getReelById error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   GET USER REELS
====================================================== */
export const getUserReels = async (userId) => {
  try {
    if (!userId) throw new Error('User ID is required');

    const res = await api.get(`/reels/user/${userId}`);

    if (!res?.data?.success) {
      throw new Error('Failed to fetch user reels');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ getUserReels error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   LIKE / UNLIKE
====================================================== */
export const likeReel = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.put(`/reels/${reelId}/like`, null, { holdWhenOffline: true });

    if (!res?.data?.success) {
      throw new Error('Like failed');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ likeReel error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   INCREMENT VIEW
====================================================== */
export const incrementReelView = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.put(`/reels/${reelId}/view`);

    return res?.data || { success: true };
  } catch (err) {
    logger.warn('⚠️ incrementReelView error:', err.message);
    return { success: false };
  }
};

/* ======================================================
   SAVE / UNSAVE REEL
====================================================== */
export const toggleSaveReel = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.put(`/reels/${reelId}/save`, null, { holdWhenOffline: true });

    if (!res?.data?.success) {
      throw new Error('Save request failed');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ toggleSaveReel error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   GET SAVED REELS
====================================================== */
export const getSavedReels = async () => {
  try {
    const res = await api.get('/reels/saved');

    if (!res?.data?.success) {
      throw new Error('Failed to fetch saved reels');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ getSavedReels error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   REPOST REEL
====================================================== */
export const repostReel = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.post(`/reels/${reelId}/repost`);

    if (!res?.data?.success) {
      throw new Error('Repost request failed');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ repostReel error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   DELETE REEL
====================================================== */
export const deleteReel = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.delete(`/reels/${reelId}`);

    if (!res?.data?.success) {
      throw new Error('Delete failed');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ deleteReel error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   GET REEL COMMENTS
====================================================== */
export const getReelComments = async (reelId) => {
  try {
    if (!reelId) throw new Error('Reel ID is required');

    const res = await api.get(`/reels/${reelId}/comments`);

    if (!res?.data?.success) {
      throw new Error('Failed to fetch comments');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ getReelComments error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   ADD REEL COMMENT
====================================================== */
export const addReelComment = async (reelId, text) => {
  try {
    if (!reelId || !text?.trim()) {
      throw new Error('Reel ID and comment text are required');
    }

    const res = await api.post(`/reels/${reelId}/comments`, {
      text: text.trim(),
    });

    if (!res?.data?.success) {
      throw new Error('Failed to add comment');
    }

    return res.data;
  } catch (err) {
    logger.error('❌ addReelComment error:', err?.response?.data || err.message);
    throw err;
  }
};

/* ======================================================
   FULL UPLOAD FLOW
====================================================== */
export const uploadReelWithPresign = async (
  videoUri,
  caption = '',
  duration = 0
) => {
  try {
    const filename = videoUri.split('/').pop();
    const extension = filename.split('.').pop().toLowerCase();

    const mimeTypes = {
      mp4: 'video/mp4',
      mov: 'video/quicktime',
      mkv: 'video/x-matroska',
    };

    const mimeType = mimeTypes[extension] || 'video/mp4';

    const presignRes = await getReelPresignedUrl(mimeType);
    const { uploadUrl, key } = presignRes.data;

    await uploadVideoToS3(uploadUrl, videoUri, mimeType);

    const reelRes = await createReel({
      videoKey: key,
      caption,
      duration,
    });

    return reelRes;
  } catch (err) {
    logger.error('❌ uploadReelWithPresign error:', err.message);
    throw err;
  }
};

/* ======================================================
   INSIGHTS (my reels only)
   { postedAt, views, likes, comments, saves, reposts, shares, engagementRate }
====================================================== */
export const getReelInsights = async (reelId) => {
  const res = await api.get(`/reels/${reelId}/insights`);
  return res.data;
};
