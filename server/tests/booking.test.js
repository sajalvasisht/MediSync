import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import AuditLog from '../src/modules/audit/auditLog.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
import Appointment from '../src/modules/appointments/appointment.model.js';
import BookingLock from '../src/modules/appointments/bookingLock.model.js';
import Availability from '../src/modules/scheduling/availability.model.js';
import ScheduleException from '../src/modules/scheduling/scheduleException.model.js';
import DoctorProfile from '../src/modules/users/doctorProfile.model.js';
import PatientProfile from '../src/modules/users/patientProfile.model.js';
import User from '../src/modules/users/user.model.js';
import { addDays, getTodayInTimeZone, zonedWallTimeToUtc } from '../src/utils/time.js';
import {
  authHeader,
  createAdmin,
  registerDoctor,
  registerPatient,
  setAvailability,
  verifyDoctor,
  weeklyEveryDay,
} from './helpers/factories.js';
import { getTestMongoUri, stopTestMongo } from './helpers/testDb.js';

const TZ = 'Asia/Kolkata';

const createWorld = async ({ doctorOverrides = {}, verified = true } = {}) => {
  const admin = await createAdmin();
  const doctor = await registerDoctor('doctor@medisync.test', doctorOverrides);
  if (verified) {
    await verifyDoctor(admin.token, doctor.doctorId);
  }
  const patient = await registerPatient('patient@medisync.test');
  await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);
  return { admin, doctor, patient };
};

const book = (token, doctorId, date, start, notes) =>
  request(app)
    .post('/api/appointments')
    .set(authHeader(token))
    .send({ doctorId, date, start, notes });

const futureDate = (days = 7) => addDays(getTodayInTimeZone(TZ), days);

describe('Appointment booking and double-booking prevention', () => {
  before(async () => {
    await connectDB(await getTestMongoUri());
    await Appointment.init();
    await BookingLock.init();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      PatientProfile.deleteMany({}),
      DoctorProfile.deleteMany({}),
      Availability.deleteMany({}),
      ScheduleException.deleteMany({}),
      Appointment.deleteMany({}),
      BookingLock.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuditLog.deleteMany({}),
    ]);
  });

  after(async () => {
    await disconnectDB();
    await stopTestMongo();
  });

  it('holds a slot, removes it from availability, and confirms it', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();

    const hold = await book(patient.token, doctor.doctorId, date, '09:00', 'Chest pain').expect(201);
    assert.equal(hold.body.success, true);
    assert.equal(hold.body.data.appointment.status, 'HELD');
    assert.ok(hold.body.data.appointment.expiresAt);
    assert.equal(hold.body.data.appointment.start, '09:00');
    assert.equal(hold.body.data.appointment.end, '09:30');
    assert.equal(hold.body.data.appointment.timezone, TZ);
    assert.equal(hold.body.data.appointment.doctor.name, 'Dr. Test Doctor');
    assert.equal(hold.body.data.appointment.patient.id, patient.userId);

    const slots = await request(app)
      .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
      .expect(200);
    assert.ok(!slots.body.data.days[0].slots.some((slot) => slot.start === '09:00'));

    const confirm = await request(app)
      .post(`/api/appointments/${hold.body.data.appointment.id}/confirm`)
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(confirm.body.data.appointment.status, 'CONFIRMED');
    assert.equal(confirm.body.data.appointment.expiresAt, null);
    assert.ok(confirm.body.data.appointment.confirmedAt);

    const details = await request(app)
      .get(`/api/appointments/${hold.body.data.appointment.id}`)
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(details.body.data.appointment.status, 'CONFIRMED');
    assert.equal(details.body.data.appointment.notes, 'Chest pain');
  });

  it('expires abandoned holds and frees the slot', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();

    const hold = await book(patient.token, doctor.doctorId, date, '09:00').expect(201);
    const appointmentId = hold.body.data.appointment.id;

    await Appointment.updateOne(
      { _id: appointmentId },
      { $set: { expiresAt: new Date(Date.now() - 60 * 1000) } },
    );

    const expired = await request(app)
      .post(`/api/appointments/${appointmentId}/confirm`)
      .set(authHeader(patient.token))
      .expect(409);
    assert.equal(expired.body.code, 'HOLD_EXPIRED');
    assert.equal((await Appointment.findById(appointmentId)).status, 'EXPIRED');

    const slots = await request(app)
      .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
      .expect(200);
    assert.equal(slots.body.data.days[0].slots[0].start, '09:00');
  });

  it('rejects a second booking for the same slot', async () => {
    const { doctor, patient } = await createWorld();
    const other = await registerPatient('other@medisync.test');
    const date = futureDate();

    await book(patient.token, doctor.doctorId, date, '09:00').expect(201);

    const duplicate = await book(other.token, doctor.doctorId, date, '09:00').expect(409);
    assert.equal(duplicate.body.code, 'SLOT_UNAVAILABLE');
  });

  it('allows exactly one winner for concurrent booking requests', async () => {
    const { doctor } = await createWorld();
    const date = futureDate();

    const patients = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        registerPatient(`race-${index}@medisync.test`),
      ),
    );

    const results = await Promise.all(
      patients.map((patient) => book(patient.token, doctor.doctorId, date, '09:35')),
    );

    const created = results.filter((result) => result.status === 201);
    const conflicts = results.filter((result) => result.status === 409);

    assert.equal(created.length, 1);
    assert.equal(conflicts.length, patients.length - 1);
    for (const conflict of conflicts) {
      assert.ok(
        ['SLOT_UNAVAILABLE', 'BOOKING_IN_PROGRESS'].includes(conflict.body.code),
        `Unexpected conflict code: ${conflict.body.code}`,
      );
    }

    const active = await Appointment.countDocuments({
      doctorId: doctor.doctorId,
      date,
      startMinutes: 9 * 60 + 35,
      status: { $in: ['HELD', 'CONFIRMED'] },
    });
    assert.equal(active, 1);
  });

  it('treats overlapping intervals as unavailable, not just identical starts', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();

    // An appointment that starts off the normal slot grid and spans 09:10-09:40.
    const startAt = zonedWallTimeToUtc(date, 9 * 60 + 10, TZ);
    await Appointment.create({
      doctorId: doctor.doctorId,
      doctorUserId: doctor.userId,
      patientId: patient.userId,
      date,
      startMinutes: 9 * 60 + 10,
      endMinutes: 9 * 60 + 40,
      startAt,
      endAt: new Date(startAt.getTime() + 30 * 60 * 1000),
      timezone: TZ,
      durationMinutes: 30,
      bufferMinutes: 5,
      status: 'CONFIRMED',
    });

    const slots = await request(app)
      .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
      .expect(200);
    const starts = slots.body.data.days[0].slots.map((slot) => slot.start);
    assert.deepEqual(starts.filter((start) => start < '10:10'), []);

    const overlapping = await book(patient.token, doctor.doctorId, date, '09:00').expect(409);
    assert.equal(overlapping.body.code, 'SLOT_UNAVAILABLE');
  });

  it('enforces role, ownership and bookability rules', async () => {
    const { doctor, patient } = await createWorld();
    const other = await registerPatient('other@medisync.test');
    const date = futureDate();

    await request(app)
      .post('/api/appointments')
      .send({ doctorId: doctor.doctorId, date, start: '09:00' })
      .expect(401);

    await book(doctor.token, doctor.doctorId, date, '09:00').expect(403);

    const hold = await book(patient.token, doctor.doctorId, date, '09:00').expect(201);
    await request(app)
      .post(`/api/appointments/${hold.body.data.appointment.id}/confirm`)
      .set(authHeader(other.token))
      .expect(403);

    const unverifiedDoctor = await registerDoctor('pending@medisync.test', {
      specialty: 'Dermatology',
    });
    await setAvailability(unverifiedDoctor.token, weeklyEveryDay()).expect(200);
    const notBookable = await book(
      patient.token,
      unverifiedDoctor.doctorId,
      date,
      '09:00',
    ).expect(409);
    assert.equal(notBookable.body.code, 'DOCTOR_NOT_BOOKABLE');

    await request(app)
      .patch('/api/users/me/profile')
      .set(authHeader(doctor.token))
      .send({ isAvailable: false })
      .expect(200);
    const unavailable = await book(
      other.token,
      doctor.doctorId,
      date,
      '10:10',
    ).expect(409);
    assert.equal(unavailable.body.code, 'DOCTOR_UNAVAILABLE');
  });

  it('validates dates, times and non-existent slots', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();

    const badDate = await book(patient.token, doctor.doctorId, '2027-02-30', '09:00').expect(400);
    assert.equal(badDate.body.code, 'VALIDATION_ERROR');

    const badTime = await book(patient.token, doctor.doctorId, date, '25:00').expect(400);
    assert.equal(badTime.body.code, 'VALIDATION_ERROR');

    const offGrid = await book(patient.token, doctor.doctorId, date, '09:10').expect(409);
    assert.equal(offGrid.body.code, 'SLOT_UNAVAILABLE');

    const pastDate = await book(
      patient.token,
      doctor.doctorId,
      addDays(getTodayInTimeZone(TZ), -1),
      '09:00',
    ).expect(409);
    assert.equal(pastDate.body.code, 'SLOT_UNAVAILABLE');
  });
});
