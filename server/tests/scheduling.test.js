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
import {
  addDays,
  getTodayInTimeZone,
  zonedWallTimeToUtc,
} from '../src/utils/time.js';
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

const setup = async () => {
  const admin = await createAdmin();
  const doctor = await registerDoctor();
  await verifyDoctor(admin.token, doctor.doctorId);
  const patient = await registerPatient();
  return { admin, doctor, patient };
};

const futureDate = (days = 7) => addDays(getTodayInTimeZone(TZ), days);

const createConfirmedAppointment = async ({ doctor, patient, date, startMinutes }) => {
  const duration = doctor.profile.consultationDurationMinutes || 30;
  const timezone = doctor.profile.timezone || TZ;
  const startAt = zonedWallTimeToUtc(date, startMinutes, timezone);
  return Appointment.create({
    doctorId: doctor.doctorId,
    doctorUserId: doctor.userId,
    patientId: patient.userId,
    date,
    startMinutes,
    endMinutes: startMinutes + duration,
    startAt,
    endAt: new Date(startAt.getTime() + duration * 60 * 1000),
    timezone,
    durationMinutes: duration,
    bufferMinutes: doctor.profile.bufferMinutes || 5,
    status: 'CONFIRMED',
  });
};

describe('Doctor availability, exceptions and slot generation', () => {
  before(async () => {
    await connectDB(await getTestMongoUri());
    await Appointment.init();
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

  describe('Weekly availability', () => {
    it('creates multi-range availability, reads it back, and exposes it publicly', async () => {
      const { doctor } = await setup();

      const weekly = [
        {
          dayOfWeek: 1,
          ranges: [
            { start: '09:00', end: '12:30' },
            { start: '14:00', end: '17:00' },
          ],
        },
        { dayOfWeek: 3, ranges: [{ start: '10:00', end: '11:00' }] },
      ];

      const put = await setAvailability(doctor.token, weekly).expect(200);
      assert.equal(put.body.success, true);
      assert.equal(put.body.data.timezone, TZ);
      assert.equal(put.body.data.weekly.length, 2);
      assert.deepEqual(put.body.data.weekly[0].ranges[1], {
        start: '14:00',
        end: '17:00',
      });

      const mine = await request(app)
        .get('/api/doctors/me/availability')
        .set(authHeader(doctor.token))
        .expect(200);
      assert.deepEqual(mine.body.data.weekly, put.body.data.weekly);

      const publicView = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/availability`)
        .expect(200);
      assert.deepEqual(publicView.body.data.weekly, put.body.data.weekly);
      assert.equal(publicView.body.data.consultationDurationMinutes, 30);
    });

    it('rejects overlapping and duplicate ranges', async () => {
      const { doctor } = await setup();

      const overlapping = await setAvailability(doctor.token, [
        {
          dayOfWeek: 2,
          ranges: [
            { start: '09:00', end: '11:00' },
            { start: '10:30', end: '12:00' },
          ],
        },
      ]).expect(400);
      assert.equal(overlapping.body.code, 'OVERLAPPING_TIME_RANGES');

      const inverted = await setAvailability(doctor.token, [
        { dayOfWeek: 2, ranges: [{ start: '12:00', end: '09:00' }] },
      ]).expect(400);
      assert.equal(inverted.body.code, 'VALIDATION_ERROR');

      const duplicateDay = await setAvailability(doctor.token, [
        { dayOfWeek: 2, ranges: [{ start: '09:00', end: '10:00' }] },
        { dayOfWeek: 2, ranges: [{ start: '11:00', end: '12:00' }] },
      ]).expect(400);
      assert.equal(duplicateDay.body.code, 'VALIDATION_ERROR');
    });

    it('enforces doctor ownership and hides unverified doctor schedules', async () => {
      const { doctor, patient, admin } = await setup();

      await request(app)
        .put('/api/doctors/me/availability')
        .set(authHeader(patient.token))
        .send({ weekly: weeklyEveryDay() })
        .expect(403);

      await request(app)
        .put('/api/doctors/me/availability')
        .send({ weekly: weeklyEveryDay() })
        .expect(401);

      const unverified = await registerDoctor('unverified@medisync.test');
      await request(app)
        .get(`/api/doctors/${unverified.doctorId}/availability`)
        .expect(404);
      await request(app).get(`/api/doctors/${unverified.doctorId}/slots`).expect(404);

      // The owner may still read their own unverified schedule.
      await request(app)
        .get('/api/doctors/me/availability')
        .set(authHeader(unverified.token))
        .expect(200);
    });

    it('rejects an invalid doctor timezone', async () => {
      const { doctor } = await setup();

      await request(app)
        .patch('/api/users/me/profile')
        .set(authHeader(doctor.token))
        .send({ timezone: 'Not/AZone' })
        .expect(200);

      const res = await setAvailability(doctor.token, weeklyEveryDay()).expect(400);
      assert.equal(res.body.code, 'INVALID_TIMEZONE');
    });

    it('blocks shrinking availability around a confirmed appointment', async () => {
      const { doctor, patient } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);

      const date = futureDate();
      await createConfirmedAppointment({
        doctor,
        patient,
        date,
        startMinutes: 10 * 60 + 10,
      });

      const res = await setAvailability(
        doctor.token,
        weeklyEveryDay('14:00', '16:00'),
      ).expect(409);
      assert.equal(res.body.code, 'SCHEDULE_CONFLICT');
      assert.equal(res.body.details.length, 1);
      assert.equal(res.body.details[0].date, date);
    });
  });

  describe('Schedule exceptions', () => {
    it('supports full-day leave and removes all slots for that date', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay()).expect(200);
      const date = futureDate();

      const create = await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({ date, fullDayLeave: true, note: 'Conference' })
        .expect(201);
      assert.equal(create.body.data.exception.fullDayLeave, true);

      const slots = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
        .expect(200);
      assert.equal(slots.body.data.totalSlots, 0);
      assert.deepEqual(slots.body.data.days[0].slots, []);

      const list = await request(app)
        .get('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .expect(200);
      assert.equal(list.body.data.exceptions.length, 1);
    });

    it('blocks partial-day ranges while keeping the rest of the day open', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);
      const date = futureDate();

      await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({
          date,
          unavailableRanges: [{ start: '09:00', end: '10:00' }],
        })
        .expect(201);

      const slots = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
        .expect(200);
      const starts = slots.body.data.days[0].slots.map((slot) => slot.start);
      assert.deepEqual(starts, ['10:00', '10:35', '11:10']);
    });

    it('lets a custom range replace weekly availability for one date', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);
      const date = futureDate();

      await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({
          date,
          customRanges: [{ start: '15:00', end: '16:00' }],
        })
        .expect(201);

      const slots = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
        .expect(200);
      assert.deepEqual(
        slots.body.data.days[0].slots.map((slot) => slot.start),
        ['15:00'],
      );
    });

    it('rejects duplicate exceptions for the same date', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay()).expect(200);
      const date = futureDate();

      await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({ date, fullDayLeave: true })
        .expect(201);

      const duplicate = await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({ date, unavailableRanges: [{ start: '09:00', end: '10:00' }] })
        .expect(409);
      assert.equal(duplicate.body.code, 'EXCEPTION_EXISTS');
    });

    it('does not allow leave that conflicts with a confirmed appointment', async () => {
      const { doctor, patient } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay()).expect(200);
      const date = futureDate();
      await createConfirmedAppointment({
        doctor,
        patient,
        date,
        startMinutes: 9 * 60,
      });

      const res = await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({ date, fullDayLeave: true })
        .expect(409);
      assert.equal(res.body.code, 'SCHEDULE_CONFLICT');
      assert.equal(res.body.details.length, 1);
    });

    it('supports updating and deleting an exception', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay()).expect(200);
      const date = futureDate();

      const created = await request(app)
        .post('/api/doctors/me/exceptions')
        .set(authHeader(doctor.token))
        .send({ date, fullDayLeave: true })
        .expect(201);

      const updated = await request(app)
        .patch(`/api/doctors/me/exceptions/${created.body.data.exception.id}`)
        .set(authHeader(doctor.token))
        .send({ fullDayLeave: false, unavailableRanges: [{ start: '09:00', end: '09:30' }] })
        .expect(200);
      assert.equal(updated.body.data.exception.fullDayLeave, false);

      await request(app)
        .delete(`/api/doctors/me/exceptions/${created.body.data.exception.id}`)
        .set(authHeader(doctor.token))
        .expect(200);

      const slots = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
        .expect(200);
      assert.equal(slots.body.data.days[0].slots[0].start, '09:00');
    });
  });

  describe('Slot generation', () => {
    it('generates a duration-and-buffer aware grid in the doctor timezone', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);
      const date = futureDate();

      const res = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
        .expect(200);

      const slots = res.body.data.days[0].slots;
      assert.deepEqual(
        slots.map((slot) => slot.start),
        ['09:00', '09:35', '10:10', '10:45', '11:20'],
      );

      const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
      assert.equal(formatter.format(new Date(slots[0].startAt)), '09:00');

      const expectedStart = zonedWallTimeToUtc(date, 9 * 60, TZ);
      assert.equal(slots[0].startAt, expectedStart.toISOString());
      assert.equal(slots[0].endAt, new Date(expectedStart.getTime() + 30 * 60 * 1000).toISOString());
    });

    it('never returns slots in the past', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay()).expect(200);
      const yesterday = addDays(getTodayInTimeZone(TZ), -1);

      const res = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${yesterday}`)
        .expect(200);
      assert.equal(res.body.data.totalSlots, 0);
    });

    it('excludes confirmed appointments and active holds but not expired holds', async () => {
      const { doctor, patient } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);
      const date = futureDate();

      await createConfirmedAppointment({
        doctor,
        patient,
        date,
        startMinutes: 9 * 60,
      });

      const startAt = zonedWallTimeToUtc(date, 9 * 60 + 35, TZ);
      await Appointment.create({
        doctorId: doctor.doctorId,
        doctorUserId: doctor.userId,
        patientId: patient.userId,
        date,
        startMinutes: 9 * 60 + 35,
        endMinutes: 10 * 60 + 5,
        startAt,
        endAt: new Date(startAt.getTime() + 30 * 60 * 1000),
        timezone: TZ,
        durationMinutes: 30,
        bufferMinutes: 5,
        status: 'HELD',
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      const expiredStart = zonedWallTimeToUtc(date, 10 * 60 + 10, TZ);
      await Appointment.create({
        doctorId: doctor.doctorId,
        doctorUserId: doctor.userId,
        patientId: patient.userId,
        date,
        startMinutes: 10 * 60 + 10,
        endMinutes: 10 * 60 + 40,
        startAt: expiredStart,
        endAt: new Date(expiredStart.getTime() + 30 * 60 * 1000),
        timezone: TZ,
        durationMinutes: 30,
        bufferMinutes: 5,
        status: 'HELD',
        expiresAt: new Date(Date.now() - 60 * 1000),
      });

      const res = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=${date}`)
        .expect(200);
      assert.deepEqual(
        res.body.data.days[0].slots.map((slot) => slot.start),
        ['10:10', '10:45', '11:20'],
      );
    });

    it('validates the requested range', async () => {
      const { doctor } = await setup();
      await setAvailability(doctor.token, weeklyEveryDay()).expect(200);

      const tooLong = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?days=40`)
        .expect(400);
      assert.equal(tooLong.body.code, 'VALIDATION_ERROR');

      const bothDateAndRange = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?date=2027-01-01&from=2027-01-02`)
        .expect(400);
      assert.equal(bothDateAndRange.body.code, 'VALIDATION_ERROR');

      const validMultiDay = await request(app)
        .get(`/api/doctors/${doctor.doctorId}/slots?days=3`)
        .expect(200);
      assert.equal(validMultiDay.body.data.days.length, 3);
    });
  });

  describe('Timezone conversion edge cases', () => {
    it('handles DST gaps and offsets', () => {
      assert.equal(zonedWallTimeToUtc('2027-03-14', 2 * 60 + 30, 'America/New_York'), null);
      assert.equal(
        zonedWallTimeToUtc('2027-03-14', 1 * 60 + 30, 'America/New_York').toISOString(),
        '2027-03-14T06:30:00.000Z',
      );
      assert.equal(
        zonedWallTimeToUtc('2027-03-14', 3 * 60 + 30, 'America/New_York').toISOString(),
        '2027-03-14T07:30:00.000Z',
      );
      assert.equal(
        zonedWallTimeToUtc('2027-01-15', 9 * 60, 'America/New_York').toISOString(),
        '2027-01-15T14:00:00.000Z',
      );
    });
  });
});
