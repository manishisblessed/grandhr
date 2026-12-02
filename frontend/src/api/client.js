import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const USER_KEY = 'hr_user';

// Auth is cookie-only (HttpOnly). A Bearer token was previously mirrored into
// localStorage under this key; clear any stale copy left by older builds.
try { localStorage.removeItem('hr_token'); } catch { /* ignore */ }

const CSRF_COOKIE = 'gh_csrf';
const MUTATING = new Set(['post', 'put', 'patch', 'delete']);

// Read the (non-HttpOnly) CSRF cookie so we can echo it back in a header —
// the double-submit pattern the backend enforces for cookie sessions.
export function readCookie(name) {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
  // Send/receive the HttpOnly auth cookies across the api subdomain.
  withCredentials: true,
});

// ----- CSRF double-submit header -----
api.interceptors.request.use(
  (config) => {
    if (MUTATING.has((config.method || 'get').toLowerCase())) {
      const csrf = readCookie(CSRF_COOKIE);
      if (csrf) config.headers['X-CSRF-Token'] = csrf;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// ----- Response interceptor: 401 -> session cleanup, surface friendlier errors -----
let onUnauthorized = null;
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

// Single-flight refresh so concurrent 401s only trigger one /auth/refresh.
let refreshPromise = null;
function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = api
      .post('/auth/refresh')
      // Success rotates the HttpOnly cookies server-side; nothing to store here.
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const original = error?.config || {};
    const url = original.url || '';
    const isAuthCall = /\/auth\/(login|register|refresh|logout|forgot|reset|forgot-username)/.test(url);

    // Access token expired: try one silent refresh, then replay the request.
    if (status === 401 && !isAuthCall && !original._retried) {
      original._retried = true;
      const ok = await refreshSession();
      if (ok) return api(original);
    }

    if (status === 401) {
      if (!isAuthCall) {
        localStorage.removeItem(USER_KEY);
        if (typeof onUnauthorized === 'function') onUnauthorized();
      }
    }

    // Subscription lapsed: the backend blocks mutating requests with 402.
    if (status === 402 && error?.response?.data?.code === 'SUBSCRIPTION_INACTIVE') {
      error.friendlyMessage =
        error?.response?.data?.message ||
        'Your subscription is inactive. Please renew your plan to continue.';
      error.subscriptionInactive = true;
      // Let shells show a persistent "renew your plan" banner.
      window.dispatchEvent(new CustomEvent('grandhr:subscription-inactive', {
        detail: { message: error.friendlyMessage },
      }));
      return Promise.reject(error);
    }

    // Network error friendly message
    if (!error.response && (error.code === 'ERR_NETWORK' || error.message?.includes('Network Error'))) {
      error.friendlyMessage =
        'Cannot reach server. Please verify the backend is running and CORS allows this origin.';
    } else if (status >= 500) {
      error.friendlyMessage = 'Server error. Please try again in a moment.';
    } else {
      error.friendlyMessage =
        error?.response?.data?.message || error.message || 'Request failed';
    }

    return Promise.reject(error);
  }
);

// Convenience helper to extract data
export const unwrap = (res) => res?.data;

export default api;
