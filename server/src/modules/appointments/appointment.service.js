import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { minutesToTimeString, timeStringToMinutes } from '../../utils/time.js';
import User, { ROLES } from '../users/user.model.js';
import DoctorProfile, { VERIFICATION_STATUS } from '../users/doctorProfile.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import {
  notifyAppointmentCancelled,
  notifyAppointmentConfirmed,
} from '../notifications/notification.service.js';
import { assertDoctorTimezone } from '../scheduling/availability.service.js';
import { buildSlotsForDoctorDate } from '../scheduling/slots.service.js';
import { withDoctorBookingLock } from './bookingLock.service.js';
import Appointment, {
  APPOINTMENT_STATUS,
  STATUS_TRANSITIONS,
} from './appointment.model.js';

const POPULATE = [
  { path: 'doctorUserId', select: 'name email' },
  { path: 'patientId', select: 'name email' },
  { path: 'doctorId', select: 'specialty city timezone' },
];

const idOf = (value) => {
  if (!value) {
    return null;
  }
  return value._id ? value._id.toString() : value.toString();
};

const serializeAppointment = (appointment) => {
  const doctorUser = appointment.doctorUserId;
  const patientUser = appointment.patientId;
  const doctorProfile = appointment.doctorId;

  return {
    id: appointment._id.toString(),
    status: appointment.status,
    date: appointment.date,
    start: minutesToTimeString(appointment.startMinutes),
    end: minutesToTimeString(appointment.endMinutes),
    startAt: appointment.startAt,
    endAt: appointment.endAt,
    timezone: appointment.timezone,
    durationMinutes: appointment.durationMinutes,
    bufferMinutes: appointment.bufferMinutes,
    expiresAt: appointment.expiresAt,
    notes: appointment.notes,
    cancelReason: appointment.cancelReason,
    cancelledAt: appointment.cancelledAt,
    confirmedAt: appointment.confirmedAt,
    completedAt: appointment.completedAt,
    doctor: {
      id: idOf(doctorProfile),
      userId: idOf(doctorUser),
      name: doctorUser && doctorUser.name ? doctorUser.name : null,
      specialty: doctorProfile && doctorProfile.specialty ? doctorProfile.specialty : null,
      city: doctorProfile && doctorProfile.city ? doctorProfile.city : null,
    },
    patient: {
      id: idOf(patientUser),
      name: patientUser && patientUser.name ? patientUser.name : null,
      email: patientUser && patientUser.email ? patientUser.email : null,
    },
    rescheduleHistory: (appointment.rescheduleHistory || []).map((entry) => ({
      fromDate: entry.fromDate,
      fromStart: minutesToTimeString(entry.fromStartMinutes),
      fromStartAt: entry.fromStartAt,
      toDate: entry.toDate,
      toStart: minutesToTimeString(entry.toStartMinutes),
      toStartAt: entry.toStartAt,
      rescheduledAt: entry.rescheduledAt,
    })),
    createdAt: appointment.createdAt,
    updatedAt: appointment.updatedAt,
  };
};

const reloadAppointment = async (appointmentId) =>
  Appointment.findById(appointmentId).populate(POPULATE);

/**
 * Mark abandoned holds as EXPIRED. Expiry is also checked lazily by every read
 * path, so a sweeper is not required for correctness.
 */
export const expireStaleHolds = async (filter = {}, now = new Date()) => {
  await Appointment.updateMany(
    { ...filter, status: APPOINTMENT_STATUS.HELD, expiresAt: { $lte: now } },
    { $set: { status: APPOINTMENT_STATUS.EXPIRED, expiredAt: now } },
  );
};

const assertTransition = (from, to) => {
  const allowed = STATUS_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw new ApiError(
      409,
      `Cannot change an appointment from ${from} to ${to}`,
      'INVALID_STATUS_TRANSITION',
    );
  }
};

const getBookableDoctor = async (doctorId) => {
  if (!mongoose.Types.ObjectId.isValid(doctorId)) {
    throw new ApiError(400, 'Invalid doctor ID format', 'INVALID_IDENTIFIER');
  }

  const profile = await DoctorProfile.findById(doctorId);
  if (!profile) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }
  if (profile.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw new ApiError(409, 'This doctor is not available for booking', 'DOCTOR_NOT_BOOKABLE');
  }
  if (!profile.isAvailable) {
    throw new ApiError(409, 'This doctor is not accepting appointments', 'DOCTOR_UNAVAILABLE');
  }

  assertDoctorTimezone(profile);

  const doctorUser = await User.findById(profile.userId).select('name email role isActive');
  if (!doctorUser || !doctorUser.isActive || doctorUser.role !== ROLES.DOCTOR) {
    throw new ApiError(409, 'This doctor is not available for booking', 'DOCTOR_NOT_BOOKABLE');
  }

  return profile;
};

const findBookableSlot = async (profile, date, start, { now, excludeAppointmentId = null }) => {
  const slots = await buildSlotsForDoctorDate(profile, date, { now, excludeAppointmentId });
  const slot = slots.find((candidate) => candidate.start === start);
  if (!slot) {
    throw new ApiError(
      409,
      'The selected slot is no longer available. Please choose another time.',
      'SLOT_UNAVAILABLE',
    );
  }
  return slot;
};

const assertCanView = (appointment, actor) => {
  if (actor.role === ROLES.ADMIN) {
    return;
  }
  if (appointment.patientId.equals(actor._id)) {
    return;
  }
  if (appointment.doctorUserId.equals(actor._id)) {
    return;
  }
  throw new ApiError(403, 'Access denied for this appointment', 'FORBIDDEN');
};

const assertCanManage = (appointment, actor) => {
  if (actor.role === ROLES.ADMIN) {
    return;
  }
  if (appointment.patientId.equals(actor._id)) {
    return;
  }
  if (appointment.doctorUserId.equals(actor._id)) {
    return;
  }
  throw new ApiError(403, 'Access denied for this appointment', 'FORBIDDEN');
};

/**
 * Create a temporary hold (10 minutes by default). This is the first half of the
 * booking lifecycle: HELD -> CONFIRMED (after payment/confirmation) or EXPIRED.
 */
export const createBookingHold = async (actor, payload, meta = {}) => {
  if (actor.role !== ROLES.PATIENT) {
    throw new ApiError(403, 'Only patients can book appointments', 'FORBIDDEN');
  }

  const profile = await getBookableDoctor(payload.doctorId);
  const now = new Date();

  let appointment;
  try {
    appointment = await withDoctorBookingLock(profile._id, async () => {
      await expireStaleHolds({ doctorId: profile._id }, now);
      const slot = await findBookableSlot(profile, payload.date, payload.start, { now });
      const expiresAt = new Date(Date.now() + env.bookingHoldMinutes * 60 * 1000);

      return Appointment.create({
        doctorId: profile._id,
        doctorUserId: profile.userId,
        patientId: actor._id,
        date: payload.date,
        startMinutes: slot.startMinutes,
        endMinutes: slot.endMinutes,
        startAt: new Date(slot.startAt),
        endAt: new Date(slot.endAt),
        timezone: profile.timezone,
        durationMinutes: profile.consultationDurationMinutes,
        bufferMinutes: profile.bufferMinutes,
        status: APPOINTMENT_STATUS.HELD,
        expiresAt,
        notes: payload.notes || '',
        createdBy: actor._id,
      });
    });
  } catch (err) {
    if (err.code === 11000) {
      throw new ApiError(
        409,
        'The selected slot is no longer available. Please choose another time.',
        'SLOT_UNAVAILABLE',
      );
    }
    throw err;
  }

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'APPOINTMENT_HELD',
    targetType: 'Appointment',
    targetId: appointment._id,
    metadata: {
      doctorId: profile._id.toString(),
      date: appointment.date,
      start: minutesToTimeString(appointment.startMinutes),
    },
    ip: meta.ip,
  });

  return serializeAppointment(await reloadAppointment(appointment._id));
};

export const confirmAppointment = async (actor, appointmentId, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }
  assertCanManage(appointment, actor);

  if (appointment.status === APPOINTMENT_STATUS.CONFIRMED) {
    return serializeAppointment(await reloadAppointment(appointment._id));
  }

  if (appointment.status !== APPOINTMENT_STATUS.HELD) {
    throw new ApiError(
      409,
      `Cannot confirm an appointment that is ${appointment.status}`,
      'INVALID_STATUS_TRANSITION',
    );
  }

  if (appointment.expiresAt && appointment.expiresAt.getTime() <= Date.now()) {
    appointment.status = APPOINTMENT_STATUS.EXPIRED;
    appointment.expiredAt = new Date();
    await appointment.save();
    throw new ApiError(409, 'This booking hold has expired', 'HOLD_EXPIRED');
  }

  if (appointment.startAt.getTime() <= Date.now()) {
    throw new ApiError(409, 'This appointment is already in the past', 'APPOINTMENT_IN_PAST');
  }

  assertTransition(appointment.status, APPOINTMENT_STATUS.CONFIRMED);

  const confirmed = await Appointment.findOneAndUpdate(
    { _id: appointment._id, status: APPOINTMENT_STATUS.HELD },
    {
      $set: {
        status: APPOINTMENT_STATUS.CONFIRMED,
        confirmedAt: new Date(),
        expiresAt: null,
      },
    },
    { new: true },
  );

  if (!confirmed) {
    throw new ApiError(
      409,
      'The booking hold changed state before it could be confirmed',
      'APPOINTMENT_STATE_CHANGED',
    );
  }

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'APPOINTMENT_CONFIRMED',
    targetType: 'Appointment',
    targetId: confirmed._id,
    metadata: { doctorId: confirmed.doctorId.toString(), date: confirmed.date },
    ip: meta.ip,
  });

  const reloaded = await reloadAppointment(confirmed._id);
  await notifyAppointmentConfirmed({
    appointment: reloaded,
    patient: reloaded.patientId,
    doctor: reloaded.doctorUserId,
  });

  return serializeAppointment(reloaded);
};

export const cancelAppointment = async (actor, appointmentId, payload = {}, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }
  assertCanManage(appointment, actor);

  if (appointment.status === APPOINTMENT_STATUS.CANCELLED) {
    return serializeAppointment(await reloadAppointment(appointment._id));
  }

  assertTransition(appointment.status, APPOINTMENT_STATUS.CANCELLED);

  appointment.status = APPOINTMENT_STATUS.CANCELLED;
  appointment.cancelReason = payload.reason || '';
  appointment.cancelledAt = new Date();
  appointment.cancelledBy = actor._id;
  await appointment.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'APPOINTMENT_CANCELLED',
    targetType: 'Appointment',
    targetId: appointment._id,
    metadata: { doctorId: appointment.doctorId.toString(), date: appointment.date },
    ip: meta.ip,
  });

  const reloaded = await reloadAppointment(appointment._id);
  await notifyAppointmentCancelled({
    appointment: reloaded,
    patient: reloaded.patientId,
    doctor: reloaded.doctorUserId,
  });

  return serializeAppointment(reloaded);
};

export const rescheduleAppointment = async (actor, appointmentId, payload, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }
  assertCanManage(appointment, actor);

  if (
    ![APPOINTMENT_STATUS.HELD, APPOINTMENT_STATUS.CONFIRMED].includes(appointment.status)
  ) {
    throw new ApiError(
      409,
      `Cannot reschedule an appointment that is ${appointment.status}`,
      'INVALID_STATUS_TRANSITION',
    );
  }

  if (
    appointment.status === APPOINTMENT_STATUS.HELD &&
    appointment.expiresAt &&
    appointment.expiresAt.getTime() <= Date.now()
  ) {
    appointment.status = APPOINTMENT_STATUS.EXPIRED;
    appointment.expiredAt = new Date();
    await appointment.save();
    throw new ApiError(409, 'This booking hold has expired', 'HOLD_EXPIRED');
  }

  if (
    appointment.date === payload.date &&
    appointment.startMinutes === timeStringToMinutes(payload.start)
  ) {
    throw new ApiError(400, 'The appointment is already at that time', 'NO_SCHEDULE_CHANGE');
  }

  const profile = await DoctorProfile.findById(appointment.doctorId);
  if (!profile) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }

  const previous = {
    fromDate: appointment.date,
    fromStartMinutes: appointment.startMinutes,
    fromStartAt: appointment.startAt,
    fromEndAt: appointment.endAt,
    toDate: payload.date,
    toStartMinutes: payload.start,
    toStartAt: null,
    toEndAt: null,
    rescheduledAt: new Date(),
    rescheduledBy: actor._id,
  };

  try {
    await withDoctorBookingLock(profile._id, async () => {
      const now = new Date();
      const slots = await buildSlotsForDoctorDate(profile, payload.date, {
        now,
        excludeAppointmentId: appointment._id,
      });
      const slot = slots.find((candidate) => candidate.start === payload.start);
      if (!slot) {
        throw new ApiError(
          409,
          'The selected slot is no longer available. Please choose another time.',
          'SLOT_UNAVAILABLE',
        );
      }

      previous.toStartMinutes = slot.startMinutes;
      previous.toStartAt = new Date(slot.startAt);
      previous.toEndAt = new Date(slot.endAt);

      appointment.date = payload.date;
      appointment.startMinutes = slot.startMinutes;
      appointment.endMinutes = slot.endMinutes;
      appointment.startAt = new Date(slot.startAt);
      appointment.endAt = new Date(slot.endAt);
      appointment.timezone = profile.timezone;
      appointment.durationMinutes = profile.consultationDurationMinutes;
      appointment.bufferMinutes = profile.bufferMinutes;
      appointment.rescheduleHistory.push(previous);

      if (appointment.status === APPOINTMENT_STATUS.HELD) {
        appointment.expiresAt = new Date(now.getTime() + env.bookingHoldMinutes * 60 * 1000);
      }

      await appointment.save();
    });
  } catch (err) {
    if (err.code === 11000) {
      throw new ApiError(
        409,
        'The selected slot is no longer available. Please choose another time.',
        'SLOT_UNAVAILABLE',
      );
    }
    throw err;
  }

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'APPOINTMENT_RESCHEDULED',
    targetType: 'Appointment',
    targetId: appointment._id,
    metadata: {
      doctorId: appointment.doctorId.toString(),
      from: previous.fromDate,
      to: appointment.date,
    },
    ip: meta.ip,
  });

  return serializeAppointment(await reloadAppointment(appointment._id));
};

export const getAppointment = async (actor, appointmentId) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  let appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }
  assertCanView(appointment, actor);

  if (
    appointment.status === APPOINTMENT_STATUS.HELD &&
    appointment.expiresAt &&
    appointment.expiresAt.getTime() <= Date.now()
  ) {
    appointment.status = APPOINTMENT_STATUS.EXPIRED;
    appointment.expiredAt = new Date();
    await appointment.save();
  }

  appointment = await reloadAppointment(appointment._id);
  return serializeAppointment(appointment);
};

export const listAppointments = async (actor, query = {}) => {
  await expireStaleHolds();

  const filter = {};

  if (actor.role === ROLES.PATIENT) {
    filter.patientId = actor._id;
  } else if (actor.role === ROLES.DOCTOR) {
    filter.doctorUserId = actor._id;
  } else if (actor.role === ROLES.ADMIN) {
    if (query.doctorId) {
      filter.doctorId = query.doctorId;
    }
    if (query.patientId) {
      filter.patientId = query.patientId;
    }
  } else {
    throw new ApiError(403, 'Access denied for appointments', 'FORBIDDEN');
  }

  if (query.status) {
    filter.status = query.status;
  }
  if (query.from || query.to) {
    filter.date = {};
    if (query.from) {
      filter.date.$gte = query.from;
    }
    if (query.to) {
      filter.date.$lte = query.to;
    }
  }

  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;

  const [appointments, total] = await Promise.all([
    Appointment.find(filter)
      .sort({ startAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate(POPULATE),
    Appointment.countDocuments(filter),
  ]);

  return {
    appointments: appointments.map(serializeAppointment),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const updateAppointmentStatus = async (actor, appointmentId, payload, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new ApiError(400, 'Invalid appointment ID format', 'INVALID_IDENTIFIER');
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new ApiError(404, 'Appointment not found', 'APPOINTMENT_NOT_FOUND');
  }

  const isDoctorOwner = appointment.doctorUserId.equals(actor._id);
  if (actor.role !== ROLES.ADMIN && !isDoctorOwner) {
    throw new ApiError(
      403,
      'Only the treating doctor can mark an appointment complete or as a no-show',
      'FORBIDDEN',
    );
  }

  assertTransition(appointment.status, payload.status);

  if (appointment.startAt.getTime() > Date.now()) {
    throw new ApiError(
      409,
      'The appointment has not started yet',
      'APPOINTMENT_NOT_STARTED',
    );
  }

  appointment.status = payload.status;
  if (payload.status === APPOINTMENT_STATUS.COMPLETED) {
    appointment.completedAt = new Date();
  }
  await appointment.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'APPOINTMENT_STATUS_UPDATED',
    targetType: 'Appointment',
    targetId: appointment._id,
    metadata: { status: payload.status, doctorId: appointment.doctorId.toString() },
    ip: meta.ip,
  });

  return serializeAppointment(await reloadAppointment(appointment._id));
};
