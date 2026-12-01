import axios from 'axios';

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5001/api'
).replace(/\/+$/, '');

export const SOCKET_URL = (
  import.meta.env.VITE_SOCKET_URL ||
  API_BASE_URL.replace(/\/api$/, '')
).replace(/\/+$/, '');

const ACCESS_TOKEN_KEY = 'medisync_access_token';
const REFRESH_TOKEN_KEY = 'medisync_refresh_token';
const REMEMBER_SESSION_KEY = 'medisync_remember_session';

const AUTH_NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh'];

const sessionExpiredListeners = new Set();

export class ApiClientError extends Error {
  constructor(
    message,
    { status = 500, code = 'API_ERROR', fieldErrors = {}, details = undefined } = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.details = details;
  }
}

export const onSessionExpired = (listener) => {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
};

const notifySessionExpired = () => {
  sessionExpiredListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  });
};

export const getStoredTokens = () => {
  if (typeof window === 'undefined') {
    return { accessToken: null, refreshToken: null };
  }
  const localAccess = window.localStorage.getItem(ACCESS_TOKEN_KEY);
  const localRefresh = window.localStorage.getItem(REFRESH_TOKEN_KEY);
  if (localAccess || localRefresh) {
    return { accessToken: localAccess, refreshToken: localRefresh };
  }
  return {
    accessToken: window.sessionStorage.getItem(ACCESS_TOKEN_KEY),
    refreshToken: window.sessionStorage.getItem(REFRESH_TOKEN_KEY),
  };
};

export const isRememberedSession = () => {
  if (typeof window === 'undefined') return true;
  return window.localStorage.getItem(REMEMBER_SESSION_KEY) !== 'false';
};

export const setStoredTokens = (tokens, remember) => {
  if (typeof window === 'undefined' || !tokens) return;

  const shouldRemember =
    typeof remember === 'boolean' ? remember : isRememberedSession();

  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  window.sessionStorage.removeItem(REFRESH_TOKEN_KEY);

  const storage = shouldRemember ? window.localStorage : window.sessionStorage;
  window.localStorage.setItem(REMEMBER_SESSION_KEY, shouldRemember ? 'true' : 'false');

  if (tokens.accessToken) {
    storage.setItem(ACCESS_TOKEN_KEY, tokens.accessToken);
  }
  if (tokens.refreshToken) {
    storage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
  }
};

export const clearStoredTokens = () => {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  window.localStorage.removeItem(REMEMBER_SESSION_KEY);
  window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  window.sessionStorage.removeItem(REFRESH_TOKEN_KEY);
};

const extractFieldErrors = (details) => {
  const fieldErrors = {};
  if (!Array.isArray(details)) return fieldErrors;
  details.forEach((item) => {
    if (item && typeof item.path === 'string' && item.path && item.message) {
      fieldErrors[item.path] = item.message;
    }
  });
  return fieldErrors;
};

export const normalizeAxiosError = (error) => {
  if (error instanceof ApiClientError) return error;

  const status = error?.response?.status || 500;
  const payload = error?.response?.data;
  const code = payload?.code || (error?.code === 'ERR_NETWORK' ? 'NETWORK_ERROR' : 'REQUEST_FAILED');
  const details = payload?.details;
  const fieldErrors = extractFieldErrors(details);

  let message = payload?.message || error?.message || `Request failed (${status})`;
  if (error?.code === 'ERR_NETWORK' && !payload?.message) {
    message = 'Unable to reach the MediSync server. Please check that the backend is running.';
  }

  return new ApiClientError(message, {
    status,
    code,
    fieldErrors,
    details,
  });
};

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

apiClient.interceptors.request.use((config) => {
  if (config.data instanceof FormData && config.headers) {
    delete config.headers['Content-Type'];
  }

  if (!config._skipAuth) {
    const { accessToken } = getStoredTokens();
    if (accessToken) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${accessToken}`;
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;
    const requestUrl = originalRequest?.url || '';

    const isExcludedPath = AUTH_NO_REFRESH_PATHS.some((excluded) =>
      requestUrl.startsWith(excluded),
    );

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest._skipAuth &&
      !isExcludedPath &&
      getStoredTokens().refreshToken
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((newAccessToken) => {
          originalRequest.headers = originalRequest.headers || {};
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
          return apiClient(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { refreshToken } = getStoredTokens();
        const refreshResponse = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          { refreshToken },
          {
            withCredentials: true,
            headers: { 'Content-Type': 'application/json' },
          },
        );
        const payload = refreshResponse.data;
        const data = payload?.data || payload;
        if (!data?.tokens?.accessToken) {
          throw new Error('Invalid refresh response');
        }
        setStoredTokens(data.tokens);
        processQueue(null, data.tokens.accessToken);
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${data.tokens.accessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        const normalized = normalizeAxiosError(refreshError);
        processQueue(normalized, null);
        clearStoredTokens();
        notifySessionExpired();
        return Promise.reject(normalized);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(normalizeAxiosError(error));
  },
);

export const unwrapResponse = (response) => {
  const payload = response?.data;
  if (payload && payload.success === false) {
    throw new ApiClientError(payload.message || 'Request failed', {
      status: response.status,
      code: payload.code || 'REQUEST_FAILED',
      fieldErrors: extractFieldErrors(payload.details),
      details: payload.details,
    });
  }
  return payload?.data !== undefined ? payload.data : payload;
};

export const extractFilename = (disposition, fallback = 'download') => {
  if (!disposition) return fallback;
  const match = /filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i.exec(disposition);
  return match ? decodeURIComponent(match[1]) : fallback;
};
