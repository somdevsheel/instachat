import axios from 'axios';
import Storage from '../utils/storage';
import { AUTH_MODE, DEFAULT_API_URL } from '../platform';

// Short-lived access tokens plus a refresh token, which travels as an
// httpOnly cookie on web ('cookie') and in the request body on mobile
// ('refresh', stored in SecureStore). See platform.js / platform.native.js.
const USE_COOKIE = AUTH_MODE === 'cookie';

const api = axios.create({
  baseURL: DEFAULT_API_URL,
  timeout: 15000,
  headers: { 'X-Auth-Mode': AUTH_MODE },
  withCredentials: USE_COOKIE,
});

// Apps may override the default backend URL once at startup.
export const configureApiBaseUrl = (url) => {
  api.defaults.baseURL = url;
};

api.interceptors.request.use(async (config) => {
  const token = await Storage.getToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Session revoked / expired / account banned: the server tags these with
// code SESSION_INVALID. Apps register what to do (log out) via
// onSessionInvalid — kept as a callback to avoid importing the store here.
let sessionInvalidHandler = null;
export const onSessionInvalid = (handler) => {
  sessionInvalidHandler = handler;
};

const reportSessionInvalid = (message) => {
  if (sessionInvalidHandler) sessionInvalidHandler(message);
};

/* =========================
   ACCESS TOKEN REFRESH
   Access tokens last ~15 minutes. On 401 TOKEN_EXPIRED, POST
   /auth/refresh (with the cookie on web, the stored refresh token on
   mobile), store the new token(s) and retry the request once.

   Single-flight: concurrent requests share one refresh call, since
   each refresh token works only once.
========================= */
let refreshInFlight = null;

/** Resolves to a new access token, or null if the session is over. */
export const refreshAccessToken = () => {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      let body = null;
      if (!USE_COOKIE) {
        const refreshToken = await Storage.getRefreshToken();
        if (!refreshToken) {
          reportSessionInvalid('Session expired. Please log in again.');
          return null;
        }
        body = { refreshToken };
      }

      // Plain axios: must not go through this client's interceptors.
      const res = await axios.post(`${api.defaults.baseURL}/auth/refresh`, body, {
        withCredentials: USE_COOKIE,
        timeout: 15000,
      });
      await Storage.setToken(res.data.token);
      if (!USE_COOKIE) await Storage.setRefreshToken(res.data.refreshToken);
      return res.data.token;
    } catch (err) {
      if (err?.response?.data?.code === 'SESSION_INVALID') {
        reportSessionInvalid(err.response.data.message);
      }
      // Network error etc.: keep the session; the next request retries.
      return null;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error?.config || {};
    const url = config.url || '';
    const code = error?.response?.data?.code;

    if (code === 'TOKEN_EXPIRED' && !config._retriedAfterRefresh) {
      const token = await refreshAccessToken();
      if (token) {
        config._retriedAfterRefresh = true;
        config.headers.Authorization = `Bearer ${token}`;
        return api(config);
      }
    }

    if (code === 'SESSION_INVALID' && !url.endsWith('/auth/logout')) {
      reportSessionInvalid(error.response.data.message);
    }
    return Promise.reject(error);
  }
);

export default api;
