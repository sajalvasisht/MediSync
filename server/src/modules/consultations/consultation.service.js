import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { decryptText, encryptText } from '../../utils/encryption.js';
import Appointment, { APPOINTMENT_STATUS } from '../appointments/appointment.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { ROLES } from '../users/user.model.js';
import Consultation, { CONSULTATION_STATUS } from './consultation.model.js';

export const buildIceServers = () => {
  const servers = env.stunUrls.map((url) => ({ urls: url }));
  if (env.turnUrl) {
    servers.push({
      urls: env.turnUrl,
      ...(env.turnUsername ? { username: env.turnUsername } : {}),
      ...(env.turnCredential ? { credential: env.turnCredential } : {}),
    });
  }
  return servers;
};

const serializeConsultation = (doc) => ({
  id: doc._id.toString(),
  appointmentId: doc.appointmentId.toString(),
  doctorId: doc.doctorId.toString(),
  doctorUserId: doc.doctorUserId.toString(),
  patientId: doc.patientId.toString(),
  roomId: doc.roomId,
  status: doc.status,
  waitingRoom: doc.waitingRoom,
  participants: (doc.participants || []).map((p) => ({
    userId: p.userId.toString(),
    role: p.role,
    joinedAt: p.joinedAt,
    leftAt: p.leftAt,
  })),
  startedAt: doc.startedAt,
  endedAt: doc.endedAt,
  durationSeconds: doc.durationSeconds,
  clinicalSummary: doc.clinicalSummary ? decryptText(doc.clinicalSummary) : '',
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const assertAppointmentParticipant = async (appointmentId, actor) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }

  const isPatient = appointment.patientId.equals(actor._id);
  const isDoctor = appointment.doctorUserId.equals(actor._id);
  const isAdmin = actor.role === ROLES.ADMIN;

  if (!isPatient && !isDoctor && !isAdmin) {
    throw new ApiError(403, 'You are not authorized to access this consultation', 'FORBIDDEN');
  }

  return appointment;
};

const getOrCreateConsultation = async (appointment) => {
  let consultation = await Consultation.findOne({ appointmentId: appointment._id });
  if (!consultation) {
    const roomId = `consult_${appointment._id.toString()}_${crypto.randomBytes(6).toString('hex')}`;
    consultation = await Consultation.create({
      appointmentId: appointment._id,
      doctorId: appointment.doctorId,
      doctorUserId: appointment.doctorUserId,
      patientId: appointment.patientId,
      roomId,
      status: CONSULTATION_STATUS.WAITING,
    });
  }
  return consultation;
};

export const issueConsultationToken = async (actor, appointmentId, meta = {}) => {
  const appointment = await assertAppointmentParticipant(appointmentId, actor);

  if (appointment.status !== APPOINTMENT_STATUS.CONFIRMED) {
    throw new ApiError(
      409,
      `Consultation room is only available for CONFIRMED appointments (current status: ${appointment.status})`,
      'CONSULTATION_NOT_CONFIRMED',
    );
  }

  const consultation = await getOrCreateConsultation(appointment);
  if (
    consultation.status === CONSULTATION_STATUS.ENDED ||
    consultation.status === CONSULTATION_STATUS.CANCELLED
  ) {
    throw new ApiError(409, 'This consultation has already ended', 'CONSULTATION_ENDED');
  }

  const roomToken = jwt.sign(
    {
      sub: actor._id.toString(),
      role: actor.role,
      appointmentId: appointment._id.toString(),
      consultationId: consultation._id.toString(),
      roomId: consultation.roomId,
      type: 'consultation_room',
    },
    env.jwtSecret,
    { expiresIn: '2h' },
  );

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'CONSULTATION_TOKEN_ISSUED',
    targetType: 'Consultation',
    targetId: consultation._id,
    metadata: { appointmentId: appointment._id.toString(), roomId: consultation.roomId },
    ip: meta.ip,
  });

  return {
    consultation: serializeConsultation(consultation),
    roomToken,
    iceServers: buildIceServers(),
  };
};

export const verifyRoomToken = (token) => {
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    if (decoded.type !== 'consultation_room') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};

export const joinConsultation = async (actor, appointmentId, meta = {}) => {
  const appointment = await assertAppointmentParticipant(appointmentId, actor);

  if (appointment.status !== APPOINTMENT_STATUS.CONFIRMED) {
    throw new ApiError(
      409,
      `Cannot join consultation for an appointment with status ${appointment.status}`,
      'CONSULTATION_NOT_CONFIRMED',
    );
  }

  const consultation = await getOrCreateConsultation(appointment);
  if (
    consultation.status === CONSULTATION_STATUS.ENDED ||
    consultation.status === CONSULTATION_STATUS.CANCELLED
  ) {
    throw new ApiError(409, 'This consultation has already ended', 'CONSULTATION_ENDED');
  }

  const now = new Date();
  if (appointment.patientId.equals(actor._id)) {
    consultation.waitingRoom.patientWaiting = true;
  } else if (appointment.doctorUserId.equals(actor._id)) {
    consultation.waitingRoom.doctorReady = true;
    consultation.waitingRoom.admittedAt = consultation.waitingRoom.admittedAt || now;
    if (consultation.status === CONSULTATION_STATUS.WAITING) {
      consultation.status = CONSULTATION_STATUS.ACTIVE;
      consultation.startedAt = consultation.startedAt || now;
    }
  }

  // Record participant join if not currently active in participants list
  const activeEntry = consultation.participants.find(
    (p) => p.userId.equals(actor._id) && !p.leftAt,
  );
  if (!activeEntry) {
    consultation.participants.push({
      userId: actor._id,
      role: actor.role,
      joinedAt: now,
      leftAt: null,
    });
  }

  await consultation.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'CONSULTATION_JOINED',
    targetType: 'Consultation',
    targetId: consultation._id,
    metadata: { appointmentId: appointment._id.toString(), status: consultation.status },
    ip: meta.ip,
  });

  return {
    consultation: serializeConsultation(consultation),
    roomId: consultation.roomId,
    iceServers: buildIceServers(),
  };
};

export const leaveConsultation = async (actor, appointmentId) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    return null;
  }
  const consultation = await Consultation.findOne({ appointmentId });
  if (!consultation) {
    return null;
  }

  const now = new Date();
  for (const p of consultation.participants) {
    if (p.userId.equals(actor._id) && !p.leftAt) {
      p.leftAt = now;
    }
  }
  if (consultation.patientId.equals(actor._id)) {
    consultation.waitingRoom.patientWaiting = false;
  } else if (consultation.doctorUserId.equals(actor._id)) {
    consultation.waitingRoom.doctorReady = false;
  }
  await consultation.save();
  return serializeConsultation(consultation);
};

export const endConsultation = async (actor, appointmentId, payload = {}, meta = {}) => {
  const appointment = await assertAppointmentParticipant(appointmentId, actor);

  if (!appointment.doctorUserId.equals(actor._id) && actor.role !== ROLES.ADMIN) {
    throw new ApiError(
      403,
      'Only the treating doctor or an admin can end the consultation',
      'FORBIDDEN',
    );
  }

  const consultation = await Consultation.findOne({ appointmentId: appointment._id });
  if (!consultation) {
    throw new ApiError(404, 'Consultation session not found', 'CONSULTATION_NOT_FOUND');
  }

  if (consultation.status === CONSULTATION_STATUS.ENDED) {
    return serializeConsultation(consultation);
  }

  const now = new Date();
  consultation.status = CONSULTATION_STATUS.ENDED;
  consultation.endedAt = now;
  if (consultation.startedAt) {
    consultation.durationSeconds = Math.max(
      0,
      Math.round((now.getTime() - consultation.startedAt.getTime()) / 1000),
    );
  }
  if (payload.clinicalSummary) {
    consultation.clinicalSummary = encryptText(payload.clinicalSummary);
  }
  for (const p of consultation.participants) {
    if (!p.leftAt) {
      p.leftAt = now;
    }
  }
  await consultation.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'CONSULTATION_ENDED',
    targetType: 'Consultation',
    targetId: consultation._id,
    metadata: {
      appointmentId: appointment._id.toString(),
      durationSeconds: consultation.durationSeconds,
    },
    ip: meta.ip,
  });

  return serializeConsultation(consultation);
};

export const getConsultation = async (actor, appointmentId) => {
  const appointment = await assertAppointmentParticipant(appointmentId, actor);
  const consultation = await Consultation.findOne({ appointmentId: appointment._id });
  if (!consultation) {
    throw new ApiError(404, 'Consultation session not found', 'CONSULTATION_NOT_FOUND');
  }
  return serializeConsultation(consultation);
};
