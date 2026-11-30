import crypto from 'crypto';
import Razorpay from 'razorpay';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import Appointment, { APPOINTMENT_STATUS } from '../appointments/appointment.model.js';
import { confirmAppointment } from '../appointments/appointment.service.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import DoctorProfile from '../users/doctorProfile.model.js';
import { ROLES } from '../users/user.model.js';
import Payment, { PAYMENT_STATUS } from './payment.model.js';

let customGateway = null;

/**
 * Override Razorpay gateway in tests.
 */
export const setPaymentGateway = (gateway) => {
  customGateway = gateway;
};

const getGateway = () => {
  if (customGateway) {
    return customGateway;
  }

  if (env.razorpayKeyId && env.razorpayKeySecret) {
    const client = new Razorpay({
      key_id: env.razorpayKeyId,
      key_secret: env.razorpayKeySecret,
    });
    return {
      orders: {
        create: (params) => client.orders.create(params),
      },
      payments: {
        refund: (paymentId, params) => client.payments.refund(paymentId, params),
      },
    };
  }

  if (env.isTest) {
    return {
      orders: {
        create: async ({ amount, currency, receipt }) => ({
          id: `order_test_${crypto.randomBytes(8).toString('hex')}`,
          amount,
          currency,
          receipt,
          status: 'created',
        }),
      },
      payments: {
        refund: async (_paymentId, { amount }) => ({
          id: `rfnd_test_${crypto.randomBytes(8).toString('hex')}`,
          amount,
          status: 'processed',
        }),
      },
    };
  }

  throw new ApiError(
    503,
    'Payment gateway is not configured on the server',
    'PAYMENT_GATEWAY_UNCONFIGURED',
  );
};

const getEffectiveKeySecret = () => {
  if (env.razorpayKeySecret) {
    return env.razorpayKeySecret;
  }
  if (env.isTest) {
    return 'test_razorpay_key_secret';
  }
  return '';
};

const verifyRazorpaySignature = ({ orderId, paymentId, signature }) => {
  const secret = getEffectiveKeySecret();
  if (!secret) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const sigBuf = Buffer.from(String(signature));
  const expBuf = Buffer.from(expected);
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
};

const serializePayment = (payment) => ({
  id: payment._id.toString(),
  appointmentId: payment.appointmentId.toString(),
  patientId: payment.patientId.toString(),
  doctorId: payment.doctorId.toString(),
  doctorUserId: payment.doctorUserId.toString(),
  amount: payment.amount,
  amountInr: Math.round(payment.amount) / 100,
  currency: payment.currency,
  razorpayOrderId: payment.razorpayOrderId,
  razorpayPaymentId: payment.razorpayPaymentId,
  receipt: payment.receipt,
  status: payment.status,
  failureReason: payment.failureReason,
  paidAt: payment.paidAt,
  refundId: payment.refundId,
  refundAmount: payment.refundAmount,
  refundedAt: payment.refundedAt,
  createdAt: payment.createdAt,
  updatedAt: payment.updatedAt,
});

export const createPaymentOrder = async (actor, { appointmentId }, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }

  if (!appointment.patientId.equals(actor._id)) {
    throw new ApiError(403, 'Only the booking patient can pay for this appointment', 'FORBIDDEN');
  }

  if (appointment.status === APPOINTMENT_STATUS.CONFIRMED) {
    const existingCaptured = await Payment.findOne({
      appointmentId: appointment._id,
      status: PAYMENT_STATUS.CAPTURED,
    });
    if (existingCaptured) {
      throw new ApiError(409, 'This appointment has already been paid for', 'ALREADY_PAID');
    }
  }

  if (appointment.status !== APPOINTMENT_STATUS.HELD) {
    throw new ApiError(
      409,
      `Cannot create payment order for an appointment that is ${appointment.status}`,
      'INVALID_APPOINTMENT_STATE',
    );
  }

  if (appointment.expiresAt && appointment.expiresAt.getTime() <= Date.now()) {
    appointment.status = APPOINTMENT_STATUS.EXPIRED;
    appointment.expiredAt = new Date();
    await appointment.save();
    throw new ApiError(409, 'This booking hold has expired', 'HOLD_EXPIRED');
  }

  const doctorProfile = await DoctorProfile.findById(appointment.doctorId).select('fee');
  if (!doctorProfile) {
    throw new ApiError(404, 'Doctor profile not found', 'DOCTOR_NOT_FOUND');
  }

  const amountPaise = Math.round(Number(doctorProfile.fee) * 100);
  if (amountPaise <= 0) {
    throw new ApiError(400, 'Consultation fee must be greater than zero for payment', 'INVALID_FEE');
  }

  // Reuse an existing pending order for this appointment if amount matches
  const existingOrder = await Payment.findOne({
    appointmentId: appointment._id,
    status: PAYMENT_STATUS.CREATED,
    amount: amountPaise,
  });

  if (existingOrder) {
    return {
      payment: serializePayment(existingOrder),
      order: {
        id: existingOrder.razorpayOrderId,
        amount: existingOrder.amount,
        currency: existingOrder.currency,
        keyId: env.razorpayKeyId || (env.isTest ? 'rzp_test_key_id' : ''),
      },
    };
  }

  const receipt = `medisync_${appointment._id.toString()}_${Date.now()}`;
  const gateway = getGateway();
  const order = await gateway.orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes: {
      appointmentId: appointment._id.toString(),
      patientId: actor._id.toString(),
    },
  });

  const payment = await Payment.create({
    appointmentId: appointment._id,
    patientId: actor._id,
    doctorId: appointment.doctorId,
    doctorUserId: appointment.doctorUserId,
    amount: amountPaise,
    currency: order.currency || 'INR',
    razorpayOrderId: order.id,
    receipt,
    status: PAYMENT_STATUS.CREATED,
  });

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'PAYMENT_ORDER_CREATED',
    targetType: 'Payment',
    targetId: payment._id,
    metadata: {
      appointmentId: appointment._id.toString(),
      amount: amountPaise,
      currency: payment.currency,
    },
    ip: meta.ip,
  });

  return {
    payment: serializePayment(payment),
    order: {
      id: order.id,
      amount: payment.amount,
      currency: payment.currency,
      keyId: env.razorpayKeyId || (env.isTest ? 'rzp_test_key_id' : ''),
    },
  };
};

export const verifyPayment = async (
  actor,
  { appointmentId, razorpayOrderId, razorpayPaymentId, razorpaySignature },
  meta = {},
) => {
  const payment = await Payment.findOne({ razorpayOrderId });
  if (!payment) {
    throw new ApiError(404, 'Payment order not found', 'PAYMENT_NOT_FOUND');
  }

  if (!payment.patientId.equals(actor._id) && actor.role !== ROLES.ADMIN) {
    throw new ApiError(403, 'Access denied for this payment', 'FORBIDDEN');
  }

  if (payment.appointmentId.toString() !== appointmentId) {
    throw new ApiError(400, 'Payment order does not match appointment', 'PAYMENT_MISMATCH');
  }

  // Idempotent return if already captured with same payment ID
  if (
    payment.status === PAYMENT_STATUS.CAPTURED &&
    payment.razorpayPaymentId === razorpayPaymentId
  ) {
    const confirmedAppt = await confirmAppointment(actor, appointmentId, meta);
    return {
      payment: serializePayment(payment),
      appointment: confirmedAppt,
    };
  }

  if (payment.status !== PAYMENT_STATUS.CREATED) {
    throw new ApiError(
      409,
      `Cannot verify a payment with status ${payment.status}`,
      'INVALID_PAYMENT_STATE',
    );
  }

  const isValid = verifyRazorpaySignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
  });

  if (!isValid) {
    payment.status = PAYMENT_STATUS.FAILED;
    payment.failureReason = 'Signature verification failed';
    await payment.save();

    await recordAuditEvent({
      actorId: actor._id,
      actorRole: actor.role,
      action: 'PAYMENT_VERIFICATION_FAILED',
      targetType: 'Payment',
      targetId: payment._id,
      metadata: { appointmentId },
      ip: meta.ip,
    });

    throw new ApiError(400, 'Invalid payment signature', 'INVALID_PAYMENT_SIGNATURE');
  }

  // Confirm appointment first so an expired hold is caught before capturing
  const confirmedAppt = await confirmAppointment(actor, appointmentId, meta);

  payment.status = PAYMENT_STATUS.CAPTURED;
  payment.razorpayPaymentId = razorpayPaymentId;
  payment.razorpaySignature = razorpaySignature;
  payment.paidAt = new Date();
  await payment.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'PAYMENT_CAPTURED',
    targetType: 'Payment',
    targetId: payment._id,
    metadata: {
      appointmentId,
      amount: payment.amount,
      currency: payment.currency,
    },
    ip: meta.ip,
  });

  return {
    payment: serializePayment(payment),
    appointment: confirmedAppt,
  };
};

export const handleRazorpayWebhook = async (rawBody, signatureHeader) => {
  const secret = env.razorpayWebhookSecret || (env.isTest ? 'test_webhook_secret' : '');
  if (!secret || !signatureHeader) {
    throw new ApiError(400, 'Missing webhook signature or configuration', 'INVALID_WEBHOOK');
  }

  const payloadString = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
  const expected = crypto.createHmac('sha256', secret).update(payloadString).digest('hex');
  const sigBuf = Buffer.from(String(signatureHeader));
  const expBuf = Buffer.from(expected);

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new ApiError(400, 'Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const event = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
  const entity = event?.payload?.payment?.entity;
  if (!entity?.order_id) {
    return { handled: false };
  }

  const payment = await Payment.findOne({ razorpayOrderId: entity.order_id });
  if (!payment) {
    return { handled: false };
  }

  if (event.event === 'payment.failed' && payment.status === PAYMENT_STATUS.CREATED) {
    payment.status = PAYMENT_STATUS.FAILED;
    payment.failureReason = entity.error_description || 'Payment failed';
    await payment.save();
  }

  return { handled: true, paymentId: payment._id.toString() };
};

export const listMyPayments = async (actor, query = {}) => {
  const filter = {};
  if (actor.role === ROLES.PATIENT) {
    filter.patientId = actor._id;
  } else if (actor.role === ROLES.DOCTOR) {
    filter.doctorUserId = actor._id;
  } else if (actor.role !== ROLES.ADMIN) {
    throw new ApiError(403, 'Access denied for payments', 'FORBIDDEN');
  }

  if (query.status) {
    filter.status = query.status;
  }

  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;

  const [payments, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Payment.countDocuments(filter),
  ]);

  return {
    payments: payments.map(serializePayment),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const refundPayment = async (actor, paymentId, _payload = {}, meta = {}) => {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new ApiError(404, 'Payment not found', 'PAYMENT_NOT_FOUND');
  }

  const isOwner = payment.patientId.equals(actor._id) || payment.doctorUserId.equals(actor._id);
  if (actor.role !== ROLES.ADMIN && !isOwner) {
    throw new ApiError(403, 'Access denied for this payment', 'FORBIDDEN');
  }

  if (payment.status === PAYMENT_STATUS.REFUNDED) {
    return serializePayment(payment);
  }

  if (payment.status !== PAYMENT_STATUS.CAPTURED) {
    throw new ApiError(
      409,
      `Cannot refund a payment with status ${payment.status}`,
      'INVALID_PAYMENT_STATE',
    );
  }

  const appointment = await Appointment.findById(payment.appointmentId);
  if (
    actor.role !== ROLES.ADMIN &&
    appointment &&
    appointment.status !== APPOINTMENT_STATUS.CANCELLED
  ) {
    throw new ApiError(
      409,
      'Appointment must be cancelled before requesting a refund',
      'APPOINTMENT_NOT_CANCELLED',
    );
  }

  const gateway = getGateway();
  const refund = await gateway.payments.refund(payment.razorpayPaymentId, {
    amount: payment.amount,
  });

  payment.status = PAYMENT_STATUS.REFUNDED;
  payment.refundId = refund.id;
  payment.refundAmount = payment.amount;
  payment.refundedAt = new Date();
  await payment.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'PAYMENT_REFUNDED',
    targetType: 'Payment',
    targetId: payment._id,
    metadata: {
      appointmentId: payment.appointmentId.toString(),
      refundAmount: payment.refundAmount,
    },
    ip: meta.ip,
  });

  return serializePayment(payment);
};
