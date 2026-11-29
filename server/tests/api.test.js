import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import AuditLog from '../src/modules/audit/auditLog.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
import DoctorProfile, { VERIFICATION_STATUS } from '../src/modules/users/doctorProfile.model.js';
import PatientProfile from '../src/modules/users/patientProfile.model.js';
import User, { ROLES } from '../src/modules/users/user.model.js';
import { getTestMongoUri, stopTestMongo } from './helpers/testDb.js';

const TEST_PASSWORD = 'Password123!';

const createAdmin = async () => {
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
  return User.create({
    name: 'Platform Admin',
    email: 'admin@medisync.test',
    passwordHash,
    role: ROLES.ADMIN,
    isEmailVerified: true,
  });
};

describe('MediSync Member 1 Backend API', () => {
  before(async () => {
    await connectDB(await getTestMongoUri());
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      PatientProfile.deleteMany({}),
      DoctorProfile.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({}),
    ]);
  });

  after(async () => {
    await disconnectDB();
    await stopTestMongo();
  });

  describe('Health & Fallback', () => {
    it('GET /api/health returns standardized success payload', async () => {
      const res = await request(app).get('/api/health').expect(200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.status, 'ok');
    });

    it('GET unknown route returns standardized 404 error', async () => {
      const res = await request(app).get('/api/non-existent').expect(404);
      assert.equal(res.body.success, false);
      assert.equal(res.body.code, 'ROUTE_NOT_FOUND');
    });
  });

  describe('Authentication & Token Lifecycle', () => {
    it('registers a patient with bcrypt-hashed password and returns JWT tokens', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Aarav Patel',
          email: 'Aarav@Example.com',
          password: TEST_PASSWORD,
          role: 'PATIENT',
          patientProfile: { city: 'Mumbai', phone: '+919876543210' },
        })
        .expect(201);

      assert.equal(res.body.success, true);
      assert.equal(res.body.data.user.email, 'aarav@example.com');
      assert.equal(res.body.data.user.role, 'PATIENT');
      assert.equal(res.body.data.user.passwordHash, undefined);
      assert.ok(res.body.data.tokens.accessToken);
      assert.ok(res.body.data.tokens.refreshToken);
      assert.equal(res.body.data.profile.city, 'Mumbai');

      const dbUser = await User.findById(res.body.data.user._id).select('+passwordHash');
      assert.ok(dbUser.passwordHash);
      assert.notEqual(dbUser.passwordHash, TEST_PASSWORD);
      assert.equal(await bcrypt.compare(TEST_PASSWORD, dbUser.passwordHash), true);
    });

    it('registers a doctor with PENDING verification status and requires specialty', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Dr. Missing Spec',
          email: 'nospec@example.com',
          password: TEST_PASSWORD,
          role: 'DOCTOR',
        })
        .expect(400);

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Dr. Priya Sharma',
          email: 'priya@medisync.test',
          password: TEST_PASSWORD,
          role: 'DOCTOR',
          doctorProfile: {
            specialty: 'Cardiology',
            city: 'Mumbai',
            fee: 800,
            language: ['English', 'Hindi'],
          },
        })
        .expect(201);

      assert.equal(res.body.data.user.role, 'DOCTOR');
      assert.equal(res.body.data.profile.verificationStatus, VERIFICATION_STATUS.PENDING);
    });

    it('blocks self-registration as ADMIN and duplicate emails', async () => {
      const adminAttempt = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Bad Actor',
          email: 'bad@example.com',
          password: TEST_PASSWORD,
          role: 'ADMIN',
        })
        .expect(400);
      assert.equal(adminAttempt.body.code, 'VALIDATION_ERROR');

      await request(app)
        .post('/api/auth/register')
        .send({ name: 'User One', email: 'dup@example.com', password: TEST_PASSWORD })
        .expect(201);

      const dupRes = await request(app)
        .post('/api/auth/register')
        .send({ name: 'User Two', email: 'dup@example.com', password: TEST_PASSWORD })
        .expect(409);
      assert.equal(dupRes.body.code, 'EMAIL_EXISTS');
    });

    it('authenticates valid credentials and rejects invalid credentials', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'Riya Sen', email: 'riya@example.com', password: TEST_PASSWORD })
        .expect(201);

      const wrongPass = await request(app)
        .post('/api/auth/login')
        .send({ email: 'riya@example.com', password: 'WrongPassword1' })
        .expect(401);
      assert.equal(wrongPass.body.code, 'INVALID_CREDENTIALS');

      const unknownEmail = await request(app)
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: TEST_PASSWORD })
        .expect(401);
      assert.equal(unknownEmail.body.code, 'INVALID_CREDENTIALS');

      const validLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'riya@example.com', password: TEST_PASSWORD })
        .expect(200);
      assert.ok(validLogin.body.data.tokens.accessToken);
      assert.equal(validLogin.body.data.user.passwordHash, undefined);
    });

    it('protects /api/auth/me against missing or invalid JWTs', async () => {
      const missing = await request(app).get('/api/auth/me').expect(401);
      assert.equal(missing.body.code, 'AUTH_REQUIRED');

      const invalid = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-valid-jwt')
        .expect(401);
      assert.equal(invalid.body.code, 'INVALID_TOKEN');
    });

    it('rotates refresh tokens, detects token reuse, and supports logout', async () => {
      const reg = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Kabir Das', email: 'kabir@example.com', password: TEST_PASSWORD })
        .expect(201);

      const initialRefresh = reg.body.data.tokens.refreshToken;

      const refreshed = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: initialRefresh })
        .expect(200);

      const secondRefresh = refreshed.body.data.tokens.refreshToken;
      assert.notEqual(secondRefresh, initialRefresh);

      // Reusing old refresh token triggers reuse detection and revokes family
      const reuseRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: initialRefresh })
        .expect(401);
      assert.equal(reuseRes.body.code, 'TOKEN_REUSE_DETECTED');

      // Second refresh token is now also revoked due to reuse detection
      await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: secondRefresh })
        .expect(401);

      // New login + explicit logout
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'kabir@example.com', password: TEST_PASSWORD })
        .expect(200);

      await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${loginRes.body.data.tokens.accessToken}`)
        .send({ refreshToken: loginRes.body.data.tokens.refreshToken })
        .expect(200);

      await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: loginRes.body.data.tokens.refreshToken })
        .expect(401);
    });

    it('supports logout-all and password change invalidating prior sessions', async () => {
      const reg = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Neha Verma', email: 'neha@example.com', password: TEST_PASSWORD })
        .expect(201);

      const login2 = await request(app)
        .post('/api/auth/login')
        .send({ email: 'neha@example.com', password: TEST_PASSWORD })
        .expect(200);

      await request(app)
        .post('/api/auth/logout-all')
        .set('Authorization', `Bearer ${reg.body.data.tokens.accessToken}`)
        .expect(200);

      await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: login2.body.data.tokens.refreshToken })
        .expect(401);

      const login3 = await request(app)
        .post('/api/auth/login')
        .send({ email: 'neha@example.com', password: TEST_PASSWORD })
        .expect(200);

      await request(app)
        .patch('/api/auth/change-password')
        .set('Authorization', `Bearer ${login3.body.data.tokens.accessToken}`)
        .send({
          currentPassword: TEST_PASSWORD,
          newPassword: 'NewPassword456!',
        })
        .expect(200);

      await request(app)
        .post('/api/auth/login')
        .send({ email: 'neha@example.com', password: TEST_PASSWORD })
        .expect(401);

      await request(app)
        .post('/api/auth/login')
        .send({ email: 'neha@example.com', password: 'NewPassword456!' })
        .expect(200);
    });
  });

  describe('RBAC, Ownership, User Management & Doctor Discovery', () => {
    it('enforces RBAC and ownership on user routes', async () => {
      await createAdmin();

      const p1 = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Patient One', email: 'p1@example.com', password: TEST_PASSWORD })
        .expect(201);

      const p2 = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Patient Two', email: 'p2@example.com', password: TEST_PASSWORD })
        .expect(201);

      // Patient cannot list all users
      const forbiddenList = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${p1.body.data.tokens.accessToken}`)
        .expect(403);
      assert.equal(forbiddenList.body.code, 'FORBIDDEN');

      // Patient cannot read another patient's record
      await request(app)
        .get(`/api/users/${p2.body.data.user._id}`)
        .set('Authorization', `Bearer ${p1.body.data.tokens.accessToken}`)
        .expect(403);

      // Patient can read and update own profile
      await request(app)
        .get(`/api/users/${p1.body.data.user._id}`)
        .set('Authorization', `Bearer ${p1.body.data.tokens.accessToken}`)
        .expect(200);

      const updateRes = await request(app)
        .patch('/api/users/me/profile')
        .set('Authorization', `Bearer ${p1.body.data.tokens.accessToken}`)
        .send({ city: 'Pune', bloodGroup: 'O+' })
        .expect(200);
      assert.equal(updateRes.body.data.profile.city, 'Pune');
      assert.equal(updateRes.body.data.profile.bloodGroup, 'O+');

      // Admin can list users and deactivate p2
      const adminLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@medisync.test', password: TEST_PASSWORD })
        .expect(200);

      const adminList = await request(app)
        .get('/api/users?role=PATIENT')
        .set('Authorization', `Bearer ${adminLogin.body.data.tokens.accessToken}`)
        .expect(200);
      assert.equal(adminList.body.data.pagination.total, 2);

      await request(app)
        .patch(`/api/users/${p2.body.data.user._id}/status`)
        .set('Authorization', `Bearer ${adminLogin.body.data.tokens.accessToken}`)
        .send({ isActive: false })
        .expect(200);

      // Deactivated user's existing token and login are blocked
      const blockedMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${p2.body.data.tokens.accessToken}`)
        .expect(403);
      assert.equal(blockedMe.body.code, 'ACCOUNT_INACTIVE');

      await request(app)
        .post('/api/auth/login')
        .send({ email: 'p2@example.com', password: TEST_PASSWORD })
        .expect(403);
    });

    it('hides unverified doctors until ADMIN verifies them and filters discovery accurately', async () => {
      await createAdmin();

      const doc1 = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Dr. Priya Sharma',
          email: 'priya@doc.test',
          password: TEST_PASSWORD,
          role: 'DOCTOR',
          doctorProfile: {
            specialty: 'Cardiology',
            city: 'Mumbai',
            language: ['English', 'Hindi'],
            fee: 800,
            yearsExp: 18,
            hospital: 'Kokilaben Hospital',
          },
        })
        .expect(201);

      const doc2 = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Dr. Arjun Mehta',
          email: 'arjun@doc.test',
          password: TEST_PASSWORD,
          role: 'DOCTOR',
          doctorProfile: {
            specialty: 'Dermatology',
            city: 'Delhi',
            language: ['English'],
            fee: 500,
            yearsExp: 10,
            hospital: 'Sir Ganga Ram Hospital',
          },
        })
        .expect(201);

      const doc1ProfileId = doc1.body.data.profile._id;
      const doc2ProfileId = doc2.body.data.profile._id;

      // Before verification, neither appears in discovery
      const initialList = await request(app).get('/api/doctors').expect(200);
      assert.equal(initialList.body.data.doctors.length, 0);

      await request(app).get(`/api/doctors/${doc1ProfileId}`).expect(404);

      // Doctor cannot self-verify
      await request(app)
        .patch(`/api/users/doctors/${doc1ProfileId}/verify`)
        .set('Authorization', `Bearer ${doc1.body.data.tokens.accessToken}`)
        .send({ verificationStatus: 'VERIFIED' })
        .expect(403);

      // Admin verifies both doctors
      const adminLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@medisync.test', password: TEST_PASSWORD })
        .expect(200);

      await request(app)
        .patch(`/api/users/doctors/${doc1ProfileId}/verify`)
        .set('Authorization', `Bearer ${adminLogin.body.data.tokens.accessToken}`)
        .send({ verificationStatus: 'VERIFIED', verificationNote: 'MCI verified' })
        .expect(200);

      await request(app)
        .patch(`/api/users/doctors/${doc2ProfileId}/verify`)
        .set('Authorization', `Bearer ${adminLogin.body.data.tokens.accessToken}`)
        .send({ verificationStatus: 'VERIFIED' })
        .expect(200);

      // Discovery queries
      const allVerified = await request(app).get('/api/doctors').expect(200);
      assert.equal(allVerified.body.data.doctors.length, 2);

      const bySpecialty = await request(app).get('/api/doctors?specialty=Cardiology').expect(200);
      assert.equal(bySpecialty.body.data.doctors.length, 1);
      assert.equal(bySpecialty.body.data.doctors[0].name, 'Dr. Priya Sharma');

      const byFeeAndLang = await request(app)
        .get('/api/doctors?maxFee=600&language=English')
        .expect(200);
      assert.equal(byFeeAndLang.body.data.doctors.length, 1);
      assert.equal(byFeeAndLang.body.data.doctors[0].name, 'Dr. Arjun Mehta');

      const bySearch = await request(app).get('/api/doctors?search=Kokilaben').expect(200);
      assert.equal(bySearch.body.data.doctors.length, 1);

      const detail = await request(app).get(`/api/doctors/${doc1ProfileId}`).expect(200);
      assert.equal(detail.body.data.doctor.specialty, 'Cardiology');
    });
  });
});
