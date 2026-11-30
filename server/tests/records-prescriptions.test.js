import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ensureSchedulingIndexes } from '../src/config/indexes.js';
import AuditLog from '../src/modules/audit/auditLog.model.js';
import Prescription from '../src/modules/prescriptions/prescription.model.js';
import MedicalRecord from '../src/modules/records/medicalRecord.model.js';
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

const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

describe('Medical records, prescriptions, PDF generation & security (Member 3)', () => {
  before(async () => {
    await connectDB(await getTestMongoUri());
    await ensureSchedulingIndexes();
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
    await fs.rm(env.storageDir, { recursive: true, force: true }).catch(() => {});
  });

  after(async () => {
    await fs.rm(env.storageDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDB();
    await stopTestMongo();
  });

  const setupConfirmedRelationship = async () => {
    const admin = await createAdmin();
    const doctor = await registerDoctor('doc-rec@medisync.test');
    await verifyDoctor(admin.token, doctor.doctorId);
    await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);

    const date = futureDate(3);
    const slotsRes = await getSlots(doctor.doctorId, `?date=${date}`).expect(200);
    const slot = slotsRes.body.data.days[0].slots[0];

    const patient = await registerPatient('pat-rec@medisync.test');
    const holdRes = await request(app)
      .post('/api/appointments')
      .set(authHeader(patient.token))
      .send({ doctorId: doctor.doctorId, date, start: slot.start })
      .expect(201);

    const appointmentId = holdRes.body.data.appointment.id;
    await request(app)
      .post(`/api/appointments/${appointmentId}/confirm`)
      .set(authHeader(patient.token))
      .expect(200);

    return { admin, doctor, patient, appointmentId };
  };

  it('encrypts uploaded medical files at rest, enforces signed downloads, and blocks unauthorized doctors', async () => {
    const { admin, doctor, patient } = await setupConfirmedRelationship();
    const unrelatedDoctor = await registerDoctor('doc-unrelated@medisync.test');
    await verifyDoctor(admin.token, unrelatedDoctor.doctorId);
    const otherPatient = await registerPatient('pat-other@medisync.test');

    // Reject spoofed PDF content
    await request(app)
      .post('/api/records/upload')
      .set(authHeader(patient.token))
      .field('recordType', 'LAB_REPORT')
      .field('title', 'Spoofed File')
      .attach('file', Buffer.from('not-a-pdf'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);

    // Upload valid PDF
    const uploadRes = await request(app)
      .post('/api/records/upload')
      .set(authHeader(patient.token))
      .field('recordType', 'LAB_REPORT')
      .field('title', 'Blood Panel')
      .field('description', 'Fasting lipid profile results')
      .field('allergies', 'Penicillin, Peanuts')
      .attach('file', SAMPLE_PDF, {
        filename: 'blood-panel.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const record = uploadRes.body.data.record;
    assert.equal(record.description, 'Fasting lipid profile results');
    assert.ok(record.file.downloadUrl.includes('/download?token='));

    // Verify description & file on disk are encrypted
    const dbRecord = await MedicalRecord.findById(record.id).lean();
    assert.ok(dbRecord.description.startsWith('v1:'));
    const diskBytes = await fs.readFile(path.resolve(env.storageDir, dbRecord.file.storageKey));
    assert.notEqual(diskBytes.subarray(0, 4).toString(), '%PDF');

    // Unrelated doctor and other patient are blocked
    await request(app)
      .get(`/api/records/patient/${patient.userId}`)
      .set(authHeader(unrelatedDoctor.token))
      .expect(403);

    await request(app)
      .get(`/api/records/${record.id}`)
      .set(authHeader(otherPatient.token))
      .expect(403);

    // Treating doctor CAN access patient records
    const docView = await request(app)
      .get(`/api/records/patient/${patient.userId}`)
      .set(authHeader(doctor.token))
      .expect(200);
    assert.equal(docView.body.data.records.length, 1);
    assert.deepEqual(docView.body.data.allergies, ['Penicillin', 'Peanuts']);

    // Signed download URL works without Bearer header and returns decrypted PDF
    const dlRes = await request(app).get(record.file.downloadUrl).expect(200);
    assert.equal(dlRes.headers['content-type'], 'application/pdf');
    assert.equal(dlRes.headers['cache-control'], 'no-store');
    assert.equal(Buffer.compare(dlRes.body, SAMPLE_PDF), 0);

    // Audit logs recorded
    const auditRes = await request(app)
      .get('/api/audit')
      .set(authHeader(admin.token))
      .expect(200);
    const actions = auditRes.body.data.logs.map((l) => l.action);
    assert.ok(actions.includes('MEDICAL_RECORD_CREATED'));
    assert.ok(actions.includes('MEDICAL_RECORD_DOWNLOADED'));
  });

  it('creates encrypted prescriptions, generates PDFs via PDFKit, and verifies authenticity', async () => {
    const { doctor, patient, appointmentId } = await setupConfirmedRelationship();
    const otherPatient = await registerPatient('pat-rx-other@medisync.test');

    // Patient cannot issue prescriptions
    await request(app)
      .post('/api/prescriptions')
      .set(authHeader(patient.token))
      .send({
        appointmentId,
        diagnosis: 'Mild hypertension',
        medications: [
          { name: 'Amlodipine', dosage: '5mg', frequency: 'Once daily', duration: '30 days' },
        ],
      })
      .expect(403);

    const createRes = await request(app)
      .post('/api/prescriptions')
      .set(authHeader(doctor.token))
      .send({
        appointmentId,
        diagnosis: 'Mild hypertension',
        medications: [
          {
            name: 'Amlodipine',
            dosage: '5mg',
            frequency: 'Once daily',
            duration: '30 days',
            instructions: 'Take after breakfast',
          },
        ],
        advice: 'Reduce sodium intake and monitor BP daily.',
      })
      .expect(201);

    const rx = createRes.body.data.prescription;
    assert.equal(rx.diagnosis, 'Mild hypertension');
    assert.ok(rx.verificationCode.startsWith('RX-'));

    // Verify encrypted in DB
    const rawRx = await Prescription.findById(rx.id).lean();
    assert.ok(rawRx.diagnosis.startsWith('v1:'));
    assert.ok(rawRx.advice.startsWith('v1:'));

    // Other patient cannot read
    await request(app)
      .get(`/api/prescriptions/${rx.id}`)
      .set(authHeader(otherPatient.token))
      .expect(403);

    // Patient can download PDF
    const pdfRes = await request(app)
      .get(`/api/prescriptions/${rx.id}/pdf`)
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.equal(pdfRes.body.subarray(0, 5).toString(), '%PDF-');

    // Public verification endpoint returns non-PHI validity
    const verifyRes = await request(app)
      .get(`/api/prescriptions/verify/${rx.verificationCode}`)
      .expect(200);
    assert.equal(verifyRes.body.data.verification.valid, true);
    assert.equal(verifyRes.body.data.verification.diagnosis, undefined);

    const rxAuditCount = await AuditLog.countDocuments({ targetType: 'Prescription' });
    assert.ok(rxAuditCount >= 2);
  });
});
