import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { decryptText, encryptText } from '../../utils/encryption.js';
import Appointment, { APPOINTMENT_STATUS } from '../appointments/appointment.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import Consultation from '../consultations/consultation.model.js';
import { notifyPrescriptionReady } from '../notifications/notification.service.js';
import User, { ROLES } from '../users/user.model.js';
import Prescription from './prescription.model.js';
import { generatePrescriptionPdfBuffer } from './pdf.service.js';

const POPULATE = [
  { path: 'doctorUserId', select: 'name email' },
  { path: 'patientId', select: 'name email' },
  { path: 'doctorId', select: 'specialty hospital licenseNumber' },
];

const computeSignatureHash = ({ appointmentId, doctorUserId, patientId, verificationCode }) => {
  return crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`${appointmentId}:${doctorUserId}:${patientId}:${verificationCode}`)
    .digest('hex');
};

const serializePrescription = (doc) => {
  const doctorUser = doc.doctorUserId;
  const patientUser = doc.patientId;
  const doctorProfile = doc.doctorId;

  return {
    id: doc._id.toString(),
    appointmentId: doc.appointmentId.toString(),
    consultationId: doc.consultationId ? doc.consultationId.toString() : null,
    diagnosis: decryptText(doc.diagnosis),
    medications: doc.medications,
    advice: doc.advice ? decryptText(doc.advice) : '',
    followUpDate: doc.followUpDate,
    verificationCode: doc.verificationCode,
    issuedAt: doc.issuedAt,
    doctor: {
      id: doctorProfile?._id ? doctorProfile._id.toString() : doctorProfile?.toString() || null,
      userId: doctorUser?._id ? doctorUser._id.toString() : doctorUser?.toString() || null,
      name: doctorUser?.name || null,
      specialty: doctorProfile?.specialty || null,
      hospital: doctorProfile?.hospital || null,
      licenseNumber: doctorProfile?.licenseNumber || null,
    },
    patient: {
      id: patientUser?._id ? patientUser._id.toString() : patientUser?.toString() || null,
      name: patientUser?.name || null,
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

const assertCanViewPrescription = (prescription, actor) => {
  if (actor.role === ROLES.ADMIN) return;
  const patientId = prescription.patientId?._id || prescription.patientId;
  const doctorUserId = prescription.doctorUserId?._id || prescription.doctorUserId;
  if (patientId.equals(actor._id) || doctorUserId.equals(actor._id)) {
    return;
  }
  throw new ApiError(403, 'Access denied for this prescription', 'FORBIDDEN');
};

export const createPrescription = async (actor, payload, meta = {}) => {
  if (actor.role !== ROLES.DOCTOR) {
    throw new ApiError(403, 'Only doctors can issue prescriptions', 'FORBIDDEN');
  }

  const appointment = await Appointment.findById(payload.appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }

  if (!appointment.doctorUserId.equals(actor._id)) {
    throw new ApiError(
      403,
      'You can only issue prescriptions for your own appointments',
      'FORBIDDEN',
    );
  }

  if (![APPOINTMENT_STATUS.CONFIRMED, APPOINTMENT_STATUS.COMPLETED].includes(appointment.status)) {
    throw new ApiError(
      409,
      `Cannot issue prescription for an appointment with status ${appointment.status}`,
      'INVALID_APPOINTMENT_STATE',
    );
  }

  const existing = await Prescription.findOne({ appointmentId: appointment._id });
  if (existing) {
    throw new ApiError(
      409,
      'A prescription has already been issued for this appointment',
      'PRESCRIPTION_EXISTS',
    );
  }

  const consultation = await Consultation.findOne({ appointmentId: appointment._id }).select('_id');
  const verificationCode = `RX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const signatureHash = computeSignatureHash({
    appointmentId: appointment._id.toString(),
    doctorUserId: appointment.doctorUserId.toString(),
    patientId: appointment.patientId.toString(),
    verificationCode,
  });

  const prescription = await Prescription.create({
    appointmentId: appointment._id,
    consultationId: consultation?._id || null,
    doctorId: appointment.doctorId,
    doctorUserId: appointment.doctorUserId,
    patientId: appointment.patientId,
    diagnosis: encryptText(payload.diagnosis),
    medications: payload.medications,
    advice: payload.advice ? encryptText(payload.advice) : '',
    followUpDate: payload.followUpDate ? new Date(payload.followUpDate) : null,
    verificationCode,
    signatureHash,
    issuedAt: new Date(),
  });

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'PRESCRIPTION_CREATED',
    targetType: 'Prescription',
    targetId: prescription._id,
    metadata: {
      appointmentId: appointment._id.toString(),
      patientId: appointment.patientId.toString(),
      verificationCode,
    },
    ip: meta.ip,
  });

  const patient = await User.findById(appointment.patientId).select('name email');
  await notifyPrescriptionReady({ prescription, patient });

  const populated = await Prescription.findById(prescription._id).populate(POPULATE);
  return serializePrescription(populated);
};

export const getPrescriptionById = async (actor, prescriptionId, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
    throw new ApiError(400, 'Invalid prescription ID format', 'INVALID_IDENTIFIER');
  }

  const prescription = await Prescription.findById(prescriptionId).populate(POPULATE);
  if (!prescription) {
    throw new ApiError(404, 'Prescription not found', 'PRESCRIPTION_NOT_FOUND');
  }

  assertCanViewPrescription(prescription, actor);

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'PRESCRIPTION_ACCESSED',
    targetType: 'Prescription',
    targetId: prescription._id,
    metadata: { verificationCode: prescription.verificationCode },
    ip: meta.ip,
  });

  return serializePrescription(prescription);
};

export const listMyPrescriptions = async (actor, query = {}) => {
  const filter = {};
  if (actor.role === ROLES.PATIENT) {
    filter.patientId = actor._id;
  } else if (actor.role === ROLES.DOCTOR) {
    filter.doctorUserId = actor._id;
  } else if (actor.role !== ROLES.ADMIN) {
    throw new ApiError(403, 'Access denied for prescriptions', 'FORBIDDEN');
  }

  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;

  const [prescriptions, total] = await Promise.all([
    Prescription.find(filter).sort({ issuedAt: -1 }).skip(skip).limit(limit).populate(POPULATE),
    Prescription.countDocuments(filter),
  ]);

  return {
    prescriptions: prescriptions.map(serializePrescription),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const getPrescriptionPdf = async (actor, prescriptionId, meta = {}) => {
  const serialized = await getPrescriptionById(actor, prescriptionId, meta);
  const buffer = await generatePrescriptionPdfBuffer(serialized);

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'PRESCRIPTION_PDF_DOWNLOADED',
    targetType: 'Prescription',
    targetId: prescriptionId,
    metadata: { verificationCode: serialized.verificationCode },
    ip: meta.ip,
  });

  return {
    buffer,
    filename: `prescription-${serialized.verificationCode}.pdf`,
  };
};

export const verifyPrescriptionCode = async (code) => {
  const prescription = await Prescription.findOne({ verificationCode: code.toUpperCase() }).populate([
    { path: 'doctorUserId', select: 'name' },
    { path: 'doctorId', select: 'specialty licenseNumber' },
  ]);

  if (!prescription) {
    throw new ApiError(404, 'Prescription verification code not found', 'PRESCRIPTION_NOT_FOUND');
  }

  const expectedHash = computeSignatureHash({
    appointmentId: prescription.appointmentId.toString(),
    doctorUserId: prescription.doctorUserId._id.toString(),
    patientId: prescription.patientId.toString(),
    verificationCode: prescription.verificationCode,
  });

  const valid = expectedHash === prescription.signatureHash;

  return {
    valid,
    verificationCode: prescription.verificationCode,
    issuedAt: prescription.issuedAt,
    doctor: {
      name: prescription.doctorUserId?.name || null,
      specialty: prescription.doctorId?.specialty || null,
      licenseNumber: prescription.doctorId?.licenseNumber || null,
    },
  };
};
