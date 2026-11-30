import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { ensureSchedulingIndexes } from '../src/config/indexes.js';
import {
  clearSentNotifications,
  getSentNotifications,
} from '../src/modules/notifications/notification.service.js';
import Payment from '../src/modules/payments/payment.model.js';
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

const futureDate = (daysAhead = 5) => {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

const signRazorpayTest = (orderId, paymentId) =>
  crypto
    .createHmac('sha256', 'test_razorpay_key_secret')
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

describe('Payments and notifications (Member 3)', () => {
  before(async () => {
    await connectDB(await getTestMongoUri());
    await ensureSchedulingIndexes();
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
    clearSentNotifications();
  });

  after(async () => {
    await disconnectDB();
    await stopTestMongo();
  });

  const setupDoctorAndHold = async (fee = 750) => {
    const admin = await createAdmin();
    const doctor = await registerDoctor('doc-pay@medisync.test', { fee });
    await verifyDoctor(admin.token, doctor.doctorId);
    await setAvailability(doctor.token, weeklyEveryDay('09:00', '12:00')).expect(200);

    const date = futureDate(4);
    const slotsRes = await getSlots(doctor.doctorId, `?date=${date}`).expect(200);
    const slot = slotsRes.body.data.days[0].slots[0];

    const patient = await registerPatient('pat-pay@medisync.test');
    const holdRes = await request(app)
      .post('/api/appointments')
      .set(authHeader(patient.token))
      .send({ doctorId: doctor.doctorId, date, start: slot.start })
      .expect(201);

    return { admin, doctor, patient, appointment: holdRes.body.data.appointment };
  };

  it('creates a server-priced order, verifies signature, confirms appointment, and sends deduplicated notifications', async () => {
    const { doctor, patient, appointment } = await setupDoctorAndHold(750);

    const orderRes = await request(app)
      .post('/api/payments/create-order')
      .set(authHeader(patient.token))
      .send({ appointmentId: appointment.id })
      .expect(201);

    const { order, payment } = orderRes.body.data;
    assert.equal(order.amount, 75000); // 750 INR in paise
    assert.equal(payment.status, 'CREATED');

    const paymentId = 'pay_test_123456';
    const signature = signRazorpayTest(order.id, paymentId);

    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set(authHeader(patient.token))
      .send({
        appointmentId: appointment.id,
        razorpayOrderId: order.id,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
      })
      .expect(200);

    assert.equal(verifyRes.body.data.payment.status, 'CAPTURED');
    assert.equal(verifyRes.body.data.appointment.status, 'CONFIRMED');

    const sent = getSentNotifications();
    assert.equal(sent.length, 2); // patient + doctor confirmation

    // Idempotent re-verification should not send duplicate notifications
    const repeatRes = await request(app)
      .post('/api/payments/verify')
      .set(authHeader(patient.token))
      .send({
        appointmentId: appointment.id,
        razorpayOrderId: order.id,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
      })
      .expect(200);

    assert.equal(repeatRes.body.data.payment.status, 'CAPTURED');
    assert.equal(getSentNotifications().length, 2);

    // Doctor can view payment in /api/payments/me
    const docPayments = await request(app)
      .get('/api/payments/me')
      .set(authHeader(doctor.token))
      .expect(200);
    assert.equal(docPayments.body.data.payments.length, 1);
    assert.equal(docPayments.body.data.payments[0].amount, 75000);
  });

  it('rejects invalid payment signatures and marks payment FAILED without confirming appointment', async () => {
    const { patient, appointment } = await setupDoctorAndHold(500);

    const orderRes = await request(app)
      .post('/api/payments/create-order')
      .set(authHeader(patient.token))
      .send({ appointmentId: appointment.id })
      .expect(201);

    const res = await request(app)
      .post('/api/payments/verify')
      .set(authHeader(patient.token))
      .send({
        appointmentId: appointment.id,
        razorpayOrderId: orderRes.body.data.order.id,
        razorpayPaymentId: 'pay_tampered',
        razorpaySignature: 'invalid_signature',
      })
      .expect(400);

    assert.equal(res.body.code, 'INVALID_PAYMENT_SIGNATURE');

    const dbPayment = await Payment.findById(orderRes.body.data.payment.id);
    assert.equal(dbPayment.status, 'FAILED');

    const apptRes = await request(app)
      .get(`/api/appointments/${appointment.id}`)
      .set(authHeader(patient.token))
      .expect(200);
    assert.equal(apptRes.body.data.appointment.status, 'HELD');
  });

  it('prevents other patients from creating orders and enforces refund rules', async () => {
    const { patient, appointment } = await setupDoctorAndHold(600);
    const otherPatient = await registerPatient('other-pat@medisync.test');

    await request(app)
      .post('/api/payments/create-order')
      .set(authHeader(otherPatient.token))
      .send({ appointmentId: appointment.id })
      .expect(403);

    const orderRes = await request(app)
      .post('/api/payments/create-order')
      .set(authHeader(patient.token))
      .send({ appointmentId: appointment.id })
      .expect(201);

    const paymentId = 'pay_refund_test';
    await request(app)
      .post('/api/payments/verify')
      .set(authHeader(patient.token))
      .send({
        appointmentId: appointment.id,
        razorpayOrderId: orderRes.body.data.order.id,
        razorpayPaymentId: paymentId,
        razorpaySignature: signRazorpayTest(orderRes.body.data.order.id, paymentId),
      })
      .expect(200);

    // Cannot refund before cancellation
    await request(app)
      .post(`/api/payments/${orderRes.body.data.payment.id}/refund`)
      .set(authHeader(patient.token))
      .expect(409);

    // Cancel appointment, then refund succeeds
    await request(app)
      .post(`/api/appointments/${appointment.id}/cancel`)
      .set(authHeader(patient.token))
      .send({ reason: 'Schedule conflict' })
      .expect(200);

    const refundRes = await request(app)
      .post(`/api/payments/${orderRes.body.data.payment.id}/refund`)
      .set(authHeader(patient.token))
      .expect(200);

    assert.equal(refundRes.body.data.payment.status, 'REFUNDED');
    assert.ok(refundRes.body.data.payment.refundId);
  });
});
