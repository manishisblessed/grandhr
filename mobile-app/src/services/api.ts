import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL, TOKEN_KEY, REFRESH_TOKEN_KEY, LAST_ACTIVE_KEY } from '../constants/config';
import { Telemetry } from './telemetry';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  // `X-App-Client: mobile` marks this as a native client so the backend exempts
  // it from the browser-only Turnstile CAPTCHA (login/register/forgot).
  headers: { 'Content-Type': 'application/json', 'X-App-Client': 'mobile' },
});

let logoutCallback: (() => void) | null = null;

export function setLogoutCallback(cb: () => void) {
  logoutCallback = cb;
}

// Auth endpoints must never trigger a silent refresh/logout loop: a 401 from
// login just means wrong credentials.
const AUTH_PATH = /\/auth\/(login|register|refresh|logout|forgot-password|reset-password|forgot-username|mfa)/;

/**
 * Single-flight token refresh. Access tokens are short-lived (~15 min); before
 * this interceptor existed the app force-logged users out when they expired.
 * All concurrent 401s await the same refresh request.
 */
let refreshPromise: Promise<string | null> | null = null;

function refreshSession(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async (): Promise<string | null> => {
      const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
      if (!refreshToken) return null;
      try {
        // Bare axios call: must not run through this instance's interceptors.
        const res = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          { refreshToken },
          { timeout: 15000, headers: { 'Content-Type': 'application/json', 'X-App-Client': 'mobile' } },
        );
        const newAccess: string | undefined = res.data?.accessToken || res.data?.token;
        const newRefresh: string | undefined = res.data?.refreshToken;
        if (!newAccess) return null;
        await SecureStore.setItemAsync(TOKEN_KEY, newAccess);
        // Refresh tokens rotate on every use; keep the latest one.
        if (newRefresh) await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, newRefresh);
        return newAccess;
      } catch {
        return null;
      }
    })();
    refreshPromise.finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

api.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      // refresh the activity marker on every authenticated request so the
      // idle watcher has a reliable signal even if UI events are missed.
      SecureStore.setItemAsync(LAST_ACTIVE_KEY, Date.now().toString()).catch(() => {});
    }
    return config;
  },
  (error) => Promise.reject(error),
);

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const status = error.response?.status;
    const original = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    const url = original?.url || '';
    const isAuthCall = AUTH_PATH.test(url);

    // Expired access token: try one silent refresh, then replay the request.
    if (status === 401 && original && !isAuthCall && !original._retried) {
      original._retried = true;
      const newToken = await refreshSession();
      if (newToken) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      }
    }

    if (status === 401 && !isAuthCall) {
      await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY).catch(() => {});
      logoutCallback?.();
    } else if (error.response && error.response.status >= 500) {
      Telemetry.captureError(error, {
        url: error.config?.url,
        method: error.config?.method,
        status: error.response.status,
      });
    }
    return Promise.reject(error);
  },
);

export default api;
