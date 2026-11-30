import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { ensureSchedulingIndexes } from '../src/config/indexes.js';
import Consultation from '../src/modules/consultations/consultation.model.js';
import {
  authHeader,
  createAdmin,
  getSlots,
  registerDoctor,
  registerPatient,
  setAvailability,
  verifyDoctor,
  weeklyEveryDay,
} from './helpers/factories.js';
import { getTestMongoUri, stopTestMongo } from './helpers/testDb.js';

const futureDate = (daysAhead = 4) => {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

describe('Video consultations & room authorization (Member 3)', () => {
  before(async () => {
    await connectDB(await getTestMongoUri());
    await ensureSchedulingIndexes();
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });

  after(async () => {
    await disconnectDB();
    await stopTestMongo();
  });

  const setupAppointment = async ({ confirm = true } = {}) => {
    const admin = await createAdmin();
    const doctor = await registerDoctor('doc-consult@medisync.test');
    await verifyDoctor(admin.token, doctor.doctorId);
    await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);

    const date = futureDate(3);
    const slotsRes = await getSlots(doctor.doctorId, `?date=${date}`).expect(200);
    const slot = slotsRes.body.data.days[0].slots[0];

    const patient = await registerPatient('pat-consult@medisync.test');
    const holdRes = await request(app)
      .post('/api/appointments')
      .set(authHeader(patient.token))
      .send({ doctorId: doctor.doctorId, date, start: slot.start })
      .expect(201);

    const appointmentId = holdRes.body.data.appointment.id;
    if (confirm) {
      await request(app)
        .post(`/api/appointments/${appointmentId}/confirm`)
        .set(authHeader(patient.token))
        .expect(200);
    }

    return { doctor, patient, appointmentId };
  };

  it('blocks consultation token for unconfirmed (HELD) appointments', async () => {
    const { patient, appointmentId } = await setupAppointment({ confirm: false });

    const res = await request(app)
      .post(`/api/consults/${appointmentId}/token`)
      .set(authHeader(patient.token))
      .expect(409);

    assert.equal(res.body.code, 'CONSULTATION_NOT_CONFIRMED');
  });

  it('issues room tokens, tracks waiting room -> active -> ended, and encrypts clinicalSummary', async () => {
    const { doctor, patient, appointmentId } = await setupAppointment({ confirm: true });
    const outsider = await registerPatient('outsider@medisync.test');

    // Outsider is blocked
    await request(app)
      .post(`/api/consults/${appointmentId}/token`)
      .set(authHeader(outsider.token))
      .expect(403);

    // Patient gets token and joins waiting room
    const tokenRes = await request(app)
      .post(`/api/consults/${appointmentId}/token`)
      .set(authHeader(patient.token))
      .expect(200);

    assert.ok(tokenRes.body.data.roomToken);
    assert.ok(Array.isArray(tokenRes.body.data.iceServers));
    assert.equal(tokenRes.body.data.consultation.status, 'WAITING');

    const patJoin = await request(app)
      .post(`/api/consults/${appointmentId}/join`)
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(patJoin.body.data.consultation.waitingRoom.patientWaiting, true);
    assert.equal(patJoin.body.data.consultation.status, 'WAITING');

    // Doctor joins -> consultation becomes ACTIVE
    const docJoin = await request(app)
      .post(`/api/consults/${appointmentId}/join`)
      .set(authHeader(doctor.token))
      .expect(200);
    assert.equal(docJoin.body.data.consultation.waitingRoom.doctorReady, true);
    assert.equal(docJoin.body.data.consultation.status, 'ACTIVE');

    // Patient cannot end consultation
    await request(app)
      .post(`/api/consults/${appointmentId}/end`)
      .set(authHeader(patient.token))
      .expect(403);

    // Doctor ends consultation with clinicalSummary
    const endRes = await request(app)
      .post(`/api/consults/${appointmentId}/end`)
      .set(authHeader(doctor.token))
      .send({ clinicalSummary: 'Patient advised rest and hydration.' })
      .expect(200);

    assert.equal(endRes.body.data.consultation.status, 'ENDED');
    assert.equal(
      endRes.body.data.consultation.clinicalSummary,
      'Patient advised rest and hydration.',
    );

    // Verify clinicalSummary is encrypted at rest in MongoDB
    const rawDoc = await Consultation.findOne({ appointmentId }).lean();
    assert.ok(rawDoc.clinicalSummary.startsWith('v1:'));
  });
});
