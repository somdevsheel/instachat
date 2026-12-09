/**
 * Per-platform settings for the shared code: this is the web build.
 * Metro (the mobile bundler) picks platform.native.js instead; Vite
 * never looks at that file.
 */

// The refresh token is an httpOnly cookie (scoped to /api/v1/auth) that
// page scripts can't read; the browser sends it with credentials.
export const AUTH_MODE = 'cookie';

// Vite sets this: true under `vite` dev, false in `vite build` output.
export const IS_DEV = Boolean(import.meta.env?.DEV);

// The web app sets its real URLs at startup (configureApiBaseUrl /
// configureSocketUrl in main.jsx).
export const DEFAULT_API_URL = 'http://localhost:5000/api/v1';
export const DEFAULT_SOCKET_URL = 'http://localhost:5000';

// The web app shows notification toasts from the notifications slice.
export const showNotificationToast = () => {};

// Analytics platform tag (services/analytics.js).
export const ANALYTICS_PLATFORM = 'web';
