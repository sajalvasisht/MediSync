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
import { addDays, getTodayInTimeZone } from '../src/utils/time.js';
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

const createWorld = async () => {
  const admin = await createAdmin();
  const doctor = await registerDoctor('doctor@medisync.test');
  await verifyDoctor(admin.token, doctor.doctorId);
  const patient = await registerPatient('patient@medisync.test');
  const other = await registerPatient('other@medisync.test');
  await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);
  return { admin, doctor, patient, other };
};

const futureDate = (days = 7) => addDays(getTodayInTimeZone(TZ), days);

const bookAndConfirm = async (patientToken, doctorId, date, start) => {
  const hold = await request(app)
    .post('/api/appointments')
    .set(authHeader(patientToken))
    .send({ doctorId, date, start })
    .expect(201);
  const appointmentId = hold.body.data.appointment.id;
  const confirmed = await request(app)
    .post(`/api/appointments/${appointmentId}/confirm`)
    .set(authHeader(patientToken))
    .expect(200);
  return confirmed.body.data.appointment;
};

describe('Appointment management', () => {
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

  it('scopes appointment history by role and supports filters and pagination', async () => {
    const { admin, doctor, patient, other } = await createWorld();
    const date = futureDate();

    const first = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');
    const second = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:35');
    await bookAndConfirm(patient.token, doctor.doctorId, date, '10:10');

    const patientList = await request(app)
      .get('/api/appointments?limit=2')
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(patientList.body.data.pagination.total, 3);
    assert.equal(patientList.body.data.appointments.length, 2);
    assert.equal(patientList.body.data.pagination.totalPages, 2);

    const doctorList = await request(app)
      .get('/api/appointments')
      .set(authHeader(doctor.token))
      .expect(200);
    assert.equal(doctorList.body.data.pagination.total, 3);
    assert.equal(doctorList.body.data.appointments[0].patient.name, 'Test Patient');

    const adminList = await request(app)
      .get('/api/appointments')
      .set(authHeader(admin.token))
      .expect(200);
    assert.equal(adminList.body.data.pagination.total, 3);

    const otherList = await request(app)
      .get('/api/appointments')
      .set(authHeader(other.token))
      .expect(200);
    assert.equal(otherList.body.data.pagination.total, 0);

    const filtered = await request(app)
      .get(`/api/appointments?from=${date}&to=${date}&status=CONFIRMED`)
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(filtered.body.data.pagination.total, 3);

    const cancelledFilter = await request(app)
      .get('/api/appointments?status=CANCELLED')
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(cancelledFilter.body.data.pagination.total, 0);

    assert.equal(first.id !== second.id, true);
  });

  it('prevents patients from reading or changing another patient appointment', async () => {
    const { admin, doctor, patient, other } = await createWorld();
    const date = futureDate();
    const appointment = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');

    await request(app)
      .get(`/api/appointments/${appointment.id}`)
      .set(authHeader(other.token))
      .expect(403);

    await request(app)
      .post(`/api/appointments/${appointment.id}/cancel`)
      .set(authHeader(other.token))
      .send({})
      .expect(403);

    await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(other.token))
      .send({ date, start: '09:35' })
      .expect(403);

    const adminView = await request(app)
      .get(`/api/appointments/${appointment.id}`)
      .set(authHeader(admin.token))
      .expect(200);
    assert.equal(adminView.body.data.appointment.id, appointment.id);
  });

  it('cancels an appointment, frees the slot, and is idempotent', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();
    const appointment = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');

    const cancelled = await request(app)
      .post(`/api/appointments/${appointment.id}/cancel`)
      .set(authHeader(patient.token))
      .send({ reason: 'Schedule clash' })
      .expect(200);
    assert.equal(cancelled.body.data.appointment.status, 'CANCELLED');
    assert.equal(cancelled.body.data.appointment.cancelReason, 'Schedule clash');
    assert.ok(cancelled.body.data.appointment.cancelledAt);

    const again = await request(app)
      .post(`/api/appointments/${appointment.id}/cancel`)
      .set(authHeader(patient.token))
      .send({})
      .expect(200);
    assert.equal(again.body.data.appointment.status, 'CANCELLED');

    const slots = await request(app)
      .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
      .expect(200);
    assert.ok(slots.body.data.days[0].slots.some((slot) => slot.start === '09:00'));
  });

  it('reschedules to a free slot, records history, and rejects conflicts', async () => {
    const { doctor, patient, other } = await createWorld();
    const date = futureDate();
    const appointment = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');

    const rescheduled = await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(patient.token))
      .send({ date, start: '10:10' })
      .expect(200);

    const updated = rescheduled.body.data.appointment;
    assert.equal(updated.start, '10:10');
    assert.equal(updated.status, 'CONFIRMED');
    assert.equal(updated.rescheduleHistory.length, 1);
    assert.equal(updated.rescheduleHistory[0].fromStart, '09:00');
    assert.equal(updated.rescheduleHistory[0].toStart, '10:10');

    let slots = await request(app)
      .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
      .expect(200);
    assert.ok(slots.body.data.days[0].slots.some((slot) => slot.start === '09:00'));
    assert.ok(!slots.body.data.days[0].slots.some((slot) => slot.start === '10:10'));

    await bookAndConfirm(other.token, doctor.doctorId, date, '10:45');

    const conflict = await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(patient.token))
      .send({ date, start: '10:45' })
      .expect(409);
    assert.equal(conflict.body.code, 'SLOT_UNAVAILABLE');

    const sameTime = await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(patient.token))
      .send({ date, start: '10:10' })
      .expect(400);
    assert.equal(sameTime.body.code, 'NO_SCHEDULE_CHANGE');

    const invalidDate = await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(patient.token))
      .send({ date: '2027-02-30', start: '10:10' })
      .expect(400);
    assert.equal(invalidDate.body.code, 'VALIDATION_ERROR');
  });

  it('allows the doctor to reschedule their patient appointment', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();
    const appointment = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');

    const rescheduled = await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(doctor.token))
      .send({ date, start: '09:35' })
      .expect(200);
    assert.equal(rescheduled.body.data.appointment.start, '09:35');
    assert.equal(rescheduled.body.data.appointment.doctor.id, doctor.doctorId);
  });

  it('enforces valid status transitions and completion timing', async () => {
    const { doctor, patient, other } = await createWorld();
    const date = futureDate();
    const appointment = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');

    await request(app)
      .patch(`/api/appointments/${appointment.id}/status`)
      .set(authHeader(doctor.token))
      .send({ status: 'COMPLETED' })
      .expect(409);

    await request(app)
      .patch(`/api/appointments/${appointment.id}/status`)
      .set(authHeader(patient.token))
      .send({ status: 'COMPLETED' })
      .expect(403);

    // Simulate the consultation time having arrived.
    await Appointment.updateOne(
      { _id: appointment.id },
      {
        $set: {
          startAt: new Date(Date.now() - 60 * 60 * 1000),
          endAt: new Date(Date.now() - 30 * 60 * 1000),
        },
      },
    );

    const completed = await request(app)
      .patch(`/api/appointments/${appointment.id}/status`)
      .set(authHeader(doctor.token))
      .send({ status: 'COMPLETED' })
      .expect(200);
    assert.equal(completed.body.data.appointment.status, 'COMPLETED');
    assert.ok(completed.body.data.appointment.completedAt);

    const cancelCompleted = await request(app)
      .post(`/api/appointments/${appointment.id}/cancel`)
      .set(authHeader(patient.token))
      .send({})
      .expect(409);
    assert.equal(cancelCompleted.body.code, 'INVALID_STATUS_TRANSITION');

    const doctorNoShow = await bookAndConfirm(other.token, doctor.doctorId, date, '10:45');
    await Appointment.updateOne(
      { _id: doctorNoShow.id },
      { $set: { startAt: new Date(Date.now() - 60 * 1000) } },
    );

    const noShow = await request(app)
      .patch(`/api/appointments/${doctorNoShow.id}/status`)
      .set(authHeader(doctor.token))
      .send({ status: 'NO_SHOW' })
      .expect(200);
    assert.equal(noShow.body.data.appointment.status, 'NO_SHOW');
  });

  it('does not allow rescheduling or cancelling after a terminal state', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();
    const appointment = await bookAndConfirm(patient.token, doctor.doctorId, date, '09:00');

    await request(app)
      .post(`/api/appointments/${appointment.id}/cancel`)
      .set(authHeader(patient.token))
      .send({})
      .expect(200);

    const reschedule = await request(app)
      .patch(`/api/appointments/${appointment.id}/reschedule`)
      .set(authHeader(patient.token))
      .send({ date, start: '09:35' })
      .expect(409);
    assert.equal(reschedule.body.code, 'INVALID_STATUS_TRANSITION');
  });

  it('surfaces expired holds in history after the sweeper runs', async () => {
    const { doctor, patient } = await createWorld();
    const date = futureDate();

    const hold = await request(app)
      .post('/api/appointments')
      .set(authHeader(patient.token))
      .send({ doctorId: doctor.doctorId, date, start: '09:00' })
      .expect(201);

    await Appointment.updateOne(
      { _id: hold.body.data.appointment.id },
      { $set: { expiresAt: new Date(Date.now() - 60 * 1000) } },
    );

    const list = await request(app)
      .get('/api/appointments')
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(list.body.data.appointments[0].status, 'EXPIRED');
  });
});
