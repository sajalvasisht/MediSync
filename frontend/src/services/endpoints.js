import {
  apiClient,
  clearStoredTokens,
  extractFilename,
  getStoredTokens,
  setStoredTokens,
  unwrapResponse,
} from './api';

const cleanParams = (params = {}) => {
  const cleaned = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'All') {
      cleaned[key] = value;
    }
  });
  return cleaned;
};

/* ── Health ─────────────────────────────────────────────────────────────── */

export const getHealth = async () =>
  unwrapResponse(await apiClient.get('/health', { _skipAuth: true }));

/* ── Auth (/api/auth) ───────────────────────────────────────────────────── */

export const registerUser = async (input) =>
  unwrapResponse(await apiClient.post('/auth/register', input, { _skipAuth: true }));

export const loginUser = async (credentials, remember = true) => {
  const data = unwrapResponse(
    await apiClient.post('/auth/login', credentials, { _skipAuth: true }),
  );
  if (data?.tokens) {
    setStoredTokens(data.tokens, remember);
  }
  return data;
};

export const logoutUser = async () => {
  const { refreshToken } = getStoredTokens();
  try {
    await apiClient.post('/auth/logout', refreshToken ? { refreshToken } : {});
  } catch {
    // Always clear client tokens even if server token was already revoked
  } finally {
    clearStoredTokens();
  }
};

export const logoutAllSessions = async () => {
  try {
    return unwrapResponse(await apiClient.post('/auth/logout-all'));
  } finally {
    clearStoredTokens();
  }
};

export const getCurrentUser = async () =>
  unwrapResponse(await apiClient.get('/auth/me'));

export const changePassword = async (payload) =>
  unwrapResponse(await apiClient.patch('/auth/change-password', payload));

/* ── Users & Profiles (/api/users) ──────────────────────────────────────── */

export const getMyProfile = async () =>
  unwrapResponse(await apiClient.get('/users/me/profile'));

export const updateMyProfile = async (updates) =>
  unwrapResponse(await apiClient.patch('/users/me/profile', updates));

/* ── Doctors & Scheduling (/api/doctors) ────────────────────────────────── */

export const getDoctors = async (filters = {}) =>
  unwrapResponse(
    await apiClient.get('/doctors', {
      params: cleanParams(filters),
      _skipAuth: true,
    }),
  );

export const getDoctor = async (id) => {
  const data = unwrapResponse(await apiClient.get(`/doctors/${id}`));
  return data?.doctor || data;
};

export const getDoctorAvailability = async (doctorId) =>
  unwrapResponse(await apiClient.get(`/doctors/${doctorId}/availability`));

export const getDoctorSlots = async (doctorId, params = {}) => {
  const queryParams = typeof params === 'string' ? { date: params } : params;
  return unwrapResponse(
    await apiClient.get(`/doctors/${doctorId}/slots`, {
      params: cleanParams(queryParams),
    }),
  );
};

export const getMyAvailability = async () =>
  unwrapResponse(await apiClient.get('/doctors/me/availability'));

export const updateMyAvailability = async (weekly) =>
  unwrapResponse(await apiClient.put('/doctors/me/availability', { weekly }));

export const getMyScheduleExceptions = async (params = {}) =>
  unwrapResponse(
    await apiClient.get('/doctors/me/exceptions', {
      params: cleanParams(params),
    }),
  );

export const createScheduleException = async (payload) =>
  unwrapResponse(await apiClient.post('/doctors/me/exceptions', payload));

export const updateScheduleException = async (exceptionId, payload) =>
  unwrapResponse(await apiClient.patch(`/doctors/me/exceptions/${exceptionId}`, payload));

export const deleteScheduleException = async (exceptionId) =>
  unwrapResponse(await apiClient.delete(`/doctors/me/exceptions/${exceptionId}`));

/* ── Appointments (/api/appointments) ───────────────────────────────────── */

export const createAppointment = async (appointmentData) =>
  unwrapResponse(await apiClient.post('/appointments', appointmentData));

export const getAppointments = async (filters = {}) =>
  unwrapResponse(
    await apiClient.get('/appointments', {
      params: cleanParams(filters),
    }),
  );

export const getAppointmentById = async (id) =>
  unwrapResponse(await apiClient.get(`/appointments/${id}`));

export const confirmAppointment = async (id) =>
  unwrapResponse(await apiClient.post(`/appointments/${id}/confirm`));

export const cancelAppointment = async (id, reason) =>
  unwrapResponse(
    await apiClient.post(`/appointments/${id}/cancel`, reason ? { reason } : {}),
  );

export const rescheduleAppointment = async (id, payload) =>
  unwrapResponse(await apiClient.patch(`/appointments/${id}/reschedule`, payload));

export const updateAppointmentStatus = async (id, status) =>
  unwrapResponse(await apiClient.patch(`/appointments/${id}/status`, { status }));

/* ── Medical Records (/api/records) ─────────────────────────────────────── */

export const getMyRecords = async (filters = {}) =>
  unwrapResponse(
    await apiClient.get('/records/me', {
      params: cleanParams(filters),
    }),
  );

export const getPatientRecords = async (patientId, filters = {}) =>
  unwrapResponse(
    await apiClient.get(`/records/patient/${patientId}`, {
      params: cleanParams(filters),
    }),
  );

export const uploadMedicalRecord = async (formData) =>
  unwrapResponse(await apiClient.post('/records/upload', formData));

export const getMedicalRecord = async (id) =>
  unwrapResponse(await apiClient.get(`/records/${id}`));

export const downloadMedicalRecord = async (id) => {
  const response = await apiClient.get(`/records/${id}/download`, {
    responseType: 'blob',
  });
  return {
    blob: response.data,
    filename: extractFilename(response.headers['content-disposition'], `record-${id}`),
    contentType: response.headers['content-type'] || response.data?.type,
  };
};

export const deleteMedicalRecord = async (id) =>
  unwrapResponse(await apiClient.delete(`/records/${id}`));

/* ── Prescriptions (/api/prescriptions) ─────────────────────────────────── */

export const createPrescription = async (payload) =>
  unwrapResponse(await apiClient.post('/prescriptions', payload));

export const getMyPrescriptions = async (filters = {}) =>
  unwrapResponse(
    await apiClient.get('/prescriptions/me', {
      params: cleanParams(filters),
    }),
  );

export const getPrescription = async (id) =>
  unwrapResponse(await apiClient.get(`/prescriptions/${id}`));

export const downloadPrescriptionPdf = async (id) => {
  const response = await apiClient.get(`/prescriptions/${id}/pdf`, {
    responseType: 'blob',
  });
  return {
    blob: response.data,
    filename: extractFilename(response.headers['content-disposition'], `prescription-${id}.pdf`),
    contentType: response.headers['content-type'] || 'application/pdf',
  };
};

export const verifyPrescriptionCode = async (code) =>
  unwrapResponse(
    await apiClient.get(`/prescriptions/verify/${encodeURIComponent(code)}`, {
      _skipAuth: true,
    }),
  );

/* ── Consultations (/api/consults) ──────────────────────────────────────── */

export const issueConsultToken = async (appointmentId) =>
  unwrapResponse(await apiClient.post(`/consults/${appointmentId}/token`));

export const joinConsultation = async (appointmentId) =>
  unwrapResponse(await apiClient.post(`/consults/${appointmentId}/join`));

export const endConsultation = async (appointmentId, clinicalSummary) =>
  unwrapResponse(
    await apiClient.post(
      `/consults/${appointmentId}/end`,
      clinicalSummary ? { clinicalSummary } : {},
    ),
  );

export const getConsultation = async (appointmentId) =>
  unwrapResponse(await apiClient.get(`/consults/${appointmentId}`));

/* ── Follow-up Chat (/api/chats) ────────────────────────────────────────── */

export const createOrGetChatThread = async (payload) =>
  unwrapResponse(await apiClient.post('/chats', payload));

export const getChatThreads = async (params = {}) =>
  unwrapResponse(await apiClient.get('/chats', { params: cleanParams(params) }));

export const getChatMessages = async (threadId, params = {}) =>
  unwrapResponse(
    await apiClient.get(`/chats/${threadId}/messages`, {
      params: cleanParams(params),
    }),
  );

export const sendChatMessageRest = async (threadId, payload) =>
  unwrapResponse(await apiClient.post(`/chats/${threadId}/messages`, payload));

export const markChatThreadRead = async (threadId) =>
  unwrapResponse(await apiClient.patch(`/chats/${threadId}/read`));
