import bcrypt from 'bcrypt';
import request from 'supertest';
import app from '../../src/app.js';
import User, { ROLES } from '../../src/modules/users/user.model.js';

export const TEST_PASSWORD = 'Password123!';

export const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

export const createAdmin = async (email = 'admin@medisync.test') => {
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
  await User.create({
    name: 'Platform Admin',
    email,
    passwordHash,
    role: ROLES.ADMIN,
    isEmailVerified: true,
  });

  const login = await request(app)
    .post('/api/auth/login')
    .send({ email, password: TEST_PASSWORD })
    .expect(200);

  return {
    token: login.body.data.tokens.accessToken,
    userId: login.body.data.user._id,
  };
};

export const registerPatient = async (email = 'patient@medisync.test') => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Test Patient',
      email,
      password: TEST_PASSWORD,
      role: ROLES.PATIENT,
    })
    .expect(201);

  return {
    token: res.body.data.tokens.accessToken,
    userId: res.body.data.user._id,
  };
};

export const registerDoctor = async (
  email = 'doctor@medisync.test',
  profileOverrides = {},
) => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Dr. Test Doctor',
      email,
      password: TEST_PASSWORD,
      role: ROLES.DOCTOR,
      doctorProfile: {
        specialty: 'Cardiology',
        city: 'Mumbai',
        fee: 500,
        ...profileOverrides,
      },
    })
    .expect(201);

  const doctor = {
    token: res.body.data.tokens.accessToken,
    userId: res.body.data.user._id,
    doctorId: res.body.data.profile._id,
    profile: res.body.data.profile,
  };

  // Scheduling settings are intentionally not part of public registration; set
  // them the same way a real doctor would, through the profile endpoint.
  const scheduleFields = ['timezone', 'consultationDurationMinutes', 'bufferMinutes', 'isAvailable'];
  const scheduleUpdates = {};
  for (const field of scheduleFields) {
    if (profileOverrides[field] !== undefined) {
      scheduleUpdates[field] = profileOverrides[field];
    }
  }

  if (Object.keys(scheduleUpdates).length > 0) {
    const updated = await request(app)
      .patch('/api/users/me/profile')
      .set(authHeader(doctor.token))
      .send(scheduleUpdates)
      .expect(200);
    doctor.profile = updated.body.data.profile;
  }

  return doctor;
};

export const verifyDoctor = async (adminToken, doctorId) => {
  await request(app)
    .patch(`/api/users/doctors/${doctorId}/verify`)
    .set(authHeader(adminToken))
    .send({ verificationStatus: 'VERIFIED' })
    .expect(200);
};

export const weeklyEveryDay = (start = '09:00', end = '12:00') =>
  [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    ranges: [{ start, end }],
  }));

export const setAvailability = (doctorToken, weekly) =>
  request(app)
    .put('/api/doctors/me/availability')
    .set(authHeader(doctorToken))
    .send({ weekly });

export const getSlots = (doctorId, query = '') =>
  request(app).get(`/api/doctors/${doctorId}/slots${query}`);
