import initialTestimonials from '../data/testimonials';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');

const ACCESS_TOKEN_KEY = 'medisync_access_token';
const REFRESH_TOKEN_KEY = 'medisync_refresh_token';
const REMEMBER_SESSION_KEY = 'medisync_remember_session';

const AUTH_NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh'];

let refreshPromise = null;
const sessionExpiredListeners = new Set();
let localReviews = [...initialTestimonials];

export class ApiClientError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', details = undefined } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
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

const buildQueryString = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'All') {
      search.set(key, String(value));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
};

const parseResponsePayload = async (response) => {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  const text = await response.text();
  return text ? { message: text } : {};
};

const extractFilename = (disposition, fallback = 'download') => {
  if (!disposition) return fallback;
  const match = /filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i.exec(disposition);
  return match ? decodeURIComponent(match[1]) : fallback;
};

/**
 * Single-flight refresh so concurrent 401 responses share one rotation request
 * instead of tripping TOKEN_REUSE_DETECTED on the backend.
 */
export const refreshAuthSession = async () => {
  if (refreshPromise) {
    return refreshPromise;
  }

  const { refreshToken } = getStoredTokens();
  if (!refreshToken) {
    throw new ApiClientError('No refresh token available', {
      status: 401,
      code: 'REFRESH_TOKEN_MISSING',
    });
  }

  refreshPromise = (async () => {
    const response = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    const payload = await parseResponsePayload(response);
    if (!response.ok || payload?.success === false) {
      clearStoredTokens();
      notifySessionExpired();
      throw new ApiClientError(payload?.message || 'Session expired. Please sign in again.', {
        status: response.status,
        code: payload?.code || 'REFRESH_FAILED',
        details: payload?.details,
      });
    }

    const data = payload?.data || payload;
    if (data?.tokens) {
      setStoredTokens(data.tokens);
    }
    return data;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
};

/**
 * Core HTTP request helper with Bearer injection and automatic 401 token refresh.
 */
export const apiRequest = async (
  path,
  {
    method = 'GET',
    body = undefined,
    headers = {},
    auth = true,
    retryOnAuthError = true,
    responseType = 'json',
    signal = undefined,
  } = {},
) => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const requestHeaders = { ...headers };
  if (!isFormData && body !== undefined && !requestHeaders['Content-Type']) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  if (auth) {
    const { accessToken } = getStoredTokens();
    if (accessToken) {
      requestHeaders.Authorization = `Bearer ${accessToken}`;
    }
  }

  const response = await fetch(`${API_BASE}${normalizedPath}`, {
    method,
    headers: requestHeaders,
    body:
      body === undefined
        ? undefined
        : isFormData
          ? body
          : typeof body === 'string'
            ? body
            : JSON.stringify(body),
    signal,
  });

  const canAttemptRefresh =
    response.status === 401 &&
    auth &&
    retryOnAuthError &&
    !AUTH_NO_REFRESH_PATHS.some((excluded) => normalizedPath.startsWith(excluded)) &&
    Boolean(getStoredTokens().refreshToken);

  if (canAttemptRefresh) {
    await refreshAuthSession();
    return apiRequest(normalizedPath, {
      method,
      body,
      headers,
      auth,
      retryOnAuthError: false,
      responseType,
      signal,
    });
  }

  if (responseType === 'blob') {
    if (!response.ok) {
      const errPayload = await parseResponsePayload(response);
      throw new ApiClientError(errPayload?.message || 'Download failed', {
        status: response.status,
        code: errPayload?.code || 'DOWNLOAD_ERROR',
        details: errPayload?.details,
      });
    }
    const blob = await response.blob();
    const filename = extractFilename(response.headers.get('content-disposition'));
    return {
      blob,
      filename,
      contentType: response.headers.get('content-type') || blob.type,
    };
  }

  const payload = await parseResponsePayload(response);
  if (!response.ok || payload?.success === false) {
    throw new ApiClientError(payload?.message || `Request failed (${response.status})`, {
      status: response.status,
      code: payload?.code || 'REQUEST_FAILED',
      details: payload?.details,
    });
  }

  return payload?.data !== undefined ? payload.data : payload;
};

/* ── Auth Endpoints (/api/auth) ─────────────────────────────────────────── */

export const registerUser = async (input, remember = true) => {
  const data = await apiRequest('/auth/register', {
    method: 'POST',
    body: input,
    auth: false,
  });
  if (data?.tokens) {
    setStoredTokens(data.tokens, remember);
  }
  return data;
};

export const loginUser = async (credentials, remember = true) => {
  const data = await apiRequest('/auth/login', {
    method: 'POST',
    body: credentials,
    auth: false,
  });
  if (data?.tokens) {
    setStoredTokens(data.tokens, remember);
  }
  return data;
};

export const logoutUser = async () => {
  const { refreshToken } = getStoredTokens();
  try {
    await apiRequest('/auth/logout', {
      method: 'POST',
      body: refreshToken ? { refreshToken } : {},
      retryOnAuthError: false,
    });
  } catch {
    // Always clear client tokens even if server token was already revoked
  } finally {
    clearStoredTokens();
  }
};

export const logoutAllSessions = async () => {
  try {
    return await apiRequest('/auth/logout-all', {
      method: 'POST',
      retryOnAuthError: false,
    });
  } finally {
    clearStoredTokens();
  }
};

export const getCurrentUser = () => apiRequest('/auth/me');

export const changePassword = (payload) =>
  apiRequest('/auth/change-password', {
    method: 'PATCH',
    body: payload,
  });

/* ── Users & Profiles (/api/users) ──────────────────────────────────────── */

export const getMyProfile = () => apiRequest('/users/me/profile');

export const updateMyProfile = (updates) =>
  apiRequest('/users/me/profile', {
    method: 'PATCH',
    body: updates,
  });

/* ── Doctors & Scheduling (/api/doctors) ────────────────────────────────── */

export const getDoctors = async (filters = {}) => {
  const query = buildQueryString(filters);
  return apiRequest(`/doctors${query}`, { auth: false });
};

export const getDoctor = async (id) => {
  const data = await apiRequest(`/doctors/${id}`);
  return data?.doctor || data;
};

export const getDoctorAvailability = (doctorId) =>
  apiRequest(`/doctors/${doctorId}/availability`);

export const getDoctorSlots = (doctorId, params = {}) => {
  const queryParams = typeof params === 'string' ? { date: params } : params;
  const query = buildQueryString(queryParams);
  return apiRequest(`/doctors/${doctorId}/slots${query}`);
};

export const getMyAvailability = () => apiRequest('/doctors/me/availability');

export const updateMyAvailability = (weekly) =>
  apiRequest('/doctors/me/availability', {
    method: 'PUT',
    body: { weekly },
  });

export const getMyScheduleExceptions = (params = {}) => {
  const query = buildQueryString(params);
  return apiRequest(`/doctors/me/exceptions${query}`);
};

export const createScheduleException = (payload) =>
  apiRequest('/doctors/me/exceptions', {
    method: 'POST',
    body: payload,
  });

export const updateScheduleException = (exceptionId, payload) =>
  apiRequest(`/doctors/me/exceptions/${exceptionId}`, {
    method: 'PATCH',
    body: payload,
  });

export const deleteScheduleException = (exceptionId) =>
  apiRequest(`/doctors/me/exceptions/${exceptionId}`, {
    method: 'DELETE',
  });

/* ── Appointments (/api/appointments) ───────────────────────────────────── */

export const createAppointment = (appointmentData) =>
  apiRequest('/appointments', {
    method: 'POST',
    body: appointmentData,
  });

export const getAppointments = (filters = {}) => {
  const query = buildQueryString(filters);
  return apiRequest(`/appointments${query}`);
};

export const getAppointmentById = (id) => apiRequest(`/appointments/${id}`);

export const confirmAppointment = (id) =>
  apiRequest(`/appointments/${id}/confirm`, { method: 'POST' });

export const cancelAppointment = (id, reason) =>
  apiRequest(`/appointments/${id}/cancel`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });

export const rescheduleAppointment = (id, payload) =>
  apiRequest(`/appointments/${id}/reschedule`, {
    method: 'PATCH',
    body: payload,
  });

export const updateAppointmentStatus = (id, status) =>
  apiRequest(`/appointments/${id}/status`, {
    method: 'PATCH',
    body: { status },
  });

/* ── Payments (/api/payments) ───────────────────────────────────────────── */

export const createPaymentOrder = (appointmentId) =>
  apiRequest('/payments/create-order', {
    method: 'POST',
    body: { appointmentId },
  });

export const verifyPayment = (payload) =>
  apiRequest('/payments/verify', {
    method: 'POST',
    body: payload,
  });

export const getMyPayments = (filters = {}) => {
  const query = buildQueryString(filters);
  return apiRequest(`/payments/me${query}`);
};

export const refundPayment = (paymentId, reason) =>
  apiRequest(`/payments/${paymentId}/refund`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });

/* ── Medical Records (/api/records) ─────────────────────────────────────── */

export const getMyRecords = (filters = {}) => {
  const query = buildQueryString(filters);
  return apiRequest(`/records/me${query}`);
};

export const getPatientRecords = (patientId, filters = {}) => {
  const query = buildQueryString(filters);
  return apiRequest(`/records/patient/${patientId}${query}`);
};

export const uploadMedicalRecord = (formData) =>
  apiRequest('/records/upload', {
    method: 'POST',
    body: formData,
  });

export const getMedicalRecord = (id) => apiRequest(`/records/${id}`);

export const downloadMedicalRecord = (id) =>
  apiRequest(`/records/${id}/download`, { responseType: 'blob' });

export const deleteMedicalRecord = (id) =>
  apiRequest(`/records/${id}`, { method: 'DELETE' });

/* ── Prescriptions (/api/prescriptions) ─────────────────────────────────── */

export const createPrescription = (payload) =>
  apiRequest('/prescriptions', {
    method: 'POST',
    body: payload,
  });

export const getMyPrescriptions = (filters = {}) => {
  const query = buildQueryString(filters);
  return apiRequest(`/prescriptions/me${query}`);
};

export const getPrescription = (id) => apiRequest(`/prescriptions/${id}`);

export const downloadPrescriptionPdf = (id) =>
  apiRequest(`/prescriptions/${id}/pdf`, { responseType: 'blob' });

export const verifyPrescriptionCode = (code) =>
  apiRequest(`/prescriptions/verify/${encodeURIComponent(code)}`, { auth: false });

/* ── Consultations (/api/consults) ──────────────────────────────────────── */

export const issueConsultToken = (appointmentId) =>
  apiRequest(`/consults/${appointmentId}/token`, { method: 'POST' });

export const joinConsultation = (appointmentId) =>
  apiRequest(`/consults/${appointmentId}/join`, { method: 'POST' });

export const endConsultation = (appointmentId, clinicalSummary) =>
  apiRequest(`/consults/${appointmentId}/end`, {
    method: 'POST',
    body: clinicalSummary ? { clinicalSummary } : {},
  });

export const getConsultation = (appointmentId) =>
  apiRequest(`/consults/${appointmentId}`);

/* ── Health & Landing Testimonials ──────────────────────────────────────── */

export const getHealth = () => apiRequest('/health', { auth: false });

export const getReviews = async () => [...localReviews];

export const submitReview = async (reviewData) => {
  const newRev = {
    id: Date.now(),
    date: new Date().toISOString().split('T')[0],
    location: 'Verified Patient',
    ...reviewData,
  };
  localReviews = [newRev, ...localReviews];
  return newRev;
};

/* Compatibility shim for pre-Phase-5 callers */
export const bookDoctorSlot = async (doctorId, { date, slot }) => ({
  success: true,
  doctorId,
  date,
  bookedSlot: slot,
});
