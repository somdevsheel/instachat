import axios from 'axios';

// Base API URL - uses Vite proxy in dev, change for production
const API_BASE = '/api/v1';

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
    // Short-lived access token; the refresh token is an httpOnly cookie
    // (named rt_admin, so it can't collide with the web app's).
    'X-Auth-Mode': 'cookie',
    'X-Auth-Client': 'admin',
  },
  withCredentials: true,
});

// Attach token to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('admin_token');
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Access tokens last ~15 minutes. On 401 TOKEN_EXPIRED, exchange the
 * refresh cookie for a new access token and retry once. Concurrent
 * requests share one refresh (each refresh token works only once).
 */
let refreshInFlight: Promise<string | null> | null = null;

const refreshAccessToken = (): Promise<string | null> => {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = axios
    .post(`${API_BASE}/auth/refresh`, null, {
      withCredentials: true,
      headers: { 'X-Auth-Client': 'admin' },
    })
    .then((res) => {
      localStorage.setItem('admin_token', res.data.token);
      return res.data.token as string;
    })
    .catch(() => null)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
};

const endLocalSession = () => {
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_user');
  window.location.href = '/login';
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config || {};
    const isLoginCall = /\/auth\/(login|verify-2fa|resend-2fa|logout)$/.test(config.url || '');

    if (error.response?.data?.code === 'TOKEN_EXPIRED' && !config._retriedAfterRefresh) {
      const token = await refreshAccessToken();
      if (token) {
        config._retriedAfterRefresh = true;
        config.headers.Authorization = `Bearer ${token}`;
        return api(config);
      }
      endLocalSession();
    } else if (error.response?.status === 401 && !isLoginCall) {
      endLocalSession();
    }
    return Promise.reject(error);
  }
);

// ============ AUTH ============
export const authApi = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }),
  // Ends the server session and clears the refresh cookie. Takes the
  // token explicitly: the caller clears local storage right after.
  logout: (token: string) =>
    api.post('/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } }),
};

// ============ DASHBOARD ============
export const dashboardApi = {
  getStats: () => api.get('/admin/dashboard'),
};

// ============ USERS ============
export const usersApi = {
  getAll: (params: Record<string, string | number>) =>
    api.get('/admin/users', { params }),
  getById: (userId: string) => api.get(`/admin/users/${userId}`),
  ban: (userId: string, reason: string) =>
    api.put(`/admin/users/${userId}/ban`, { reason }),
  unban: (userId: string) => api.put(`/admin/users/${userId}/unban`),
  suspend: (userId: string, days: number, reason: string) =>
    api.put(`/admin/users/${userId}/suspend`, { days, reason }),
  delete: (userId: string) => api.delete(`/admin/users/${userId}`),
};

// ============ POSTS ============
export const postsApi = {
  getAll: (params: Record<string, string | number>) =>
    api.get('/admin/posts', { params }),
  delete: (postId: string) => api.delete(`/admin/posts/${postId}`),
};

// ============ REELS ============
export const reelsApi = {
  getAll: (params: Record<string, string | number>) =>
    api.get('/admin/reels', { params }),
  delete: (reelId: string) => api.delete(`/admin/reels/${reelId}`),
};

// ============ STORIES ============
export const storiesApi = {
  getAll: (params: Record<string, string | number | boolean>) =>
    api.get('/admin/stories', { params }),
  delete: (storyId: string) => api.delete(`/admin/stories/${storyId}`),
};

// ============ COMMENTS ============
export const commentsApi = {
  getAll: (params: Record<string, string | number>) =>
    api.get('/admin/comments', { params }),
  delete: (commentId: string) => api.delete(`/admin/comments/${commentId}`),
};

// ============ REPORTS ============
export const reportsApi = {
  getAll: (params: Record<string, string | number>) =>
    api.get('/admin/reports', { params }),
  getById: (reportId: string) => api.get(`/admin/reports/${reportId}`),
  takeAction: (reportId: string, action: string, adminNotes: string) =>
    api.put(`/admin/reports/${reportId}/action`, { action, adminNotes }),
  // assignee: 'me', an admin's user id, or null to unassign.
  assign: (reportId: string, assignee: string | null) =>
    api.put(`/admin/reports/${reportId}/assign`, { assignee }),
  getAdmins: () => api.get('/admin/admins'),
};

// ============ BULK ============
export interface BulkResult {
  succeeded: number;
  failed: number;
  results: Array<{ id: string; ok: boolean; status: number; message?: string }>;
}

export const bulkApi = {
  run: (type: string, action: string, ids: string[], extra: Record<string, unknown> = {}) =>
    api.post('/admin/bulk', { type, action, ids, ...extra }),
};

// ============ PRODUCT ANALYTICS ============
export const analyticsApi = {
  getOverview: (days: number) => api.get('/admin/analytics', { params: { days } }),
};

// ============ AUDIT LOG (superadmin) ============
export const auditApi = {
  getAll: (params: Record<string, string | number>) =>
    api.get('/admin/audit-log', { params }),
};

export default api;
