import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { getDayOfWeek, getTodayInTimeZone } from '../../utils/time.js';
import Availability from './availability.model.js';
import ScheduleException from './scheduleException.model.js';
import Appointment from '../appointments/appointment.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import {
  getDoctorProfileForUser,
  assertDoctorTimezone,
} from './availability.service.js';
import {
  isRangeCovered,
  normalizeRanges,
  rangesToOutput,
  resolveDayRanges,
} from './schedule.utils.js';

const serializeException = (exception) => ({
  id: exception._id.toString(),
  doctorId: exception.doctorId.toString(),
  date: exception.date,
  fullDayLeave: exception.fullDayLeave,
  customRanges: rangesToOutput(exception.customRanges),
  unavailableRanges: rangesToOutput(exception.unavailableRanges),
  note: exception.note,
  createdAt: exception.createdAt,
  updatedAt: exception.updatedAt,
});

const normalizeExceptionInput = (payload) => ({
  fullDayLeave: payload.fullDayLeave === true,
  customRanges: normalizeRanges(payload.customRanges || [], 'Custom availability ranges'),
  unavailableRanges: normalizeRanges(
    payload.unavailableRanges || [],
    'Unavailable blocks',
  ),
});

const assertExceptionShape = (exception) => {
  if (exception.fullDayLeave) {
    if (exception.customRanges.length > 0 || exception.unavailableRanges.length > 0) {
      throw new ApiError(
        400,
        'A full-day leave cannot include custom or unavailable ranges',
        'INVALID_EXCEPTION',
      );
    }
    return;
  }

  if (exception.customRanges.length === 0 && exception.unavailableRanges.length === 0) {
    throw new ApiError(
      400,
      'Provide customRanges or unavailableRanges when this is not a full-day leave',
      'INVALID_EXCEPTION',
    );
  }
};

/**
 * Ensure a proposed exception does not silently orphan confirmed future appointments
 * on that date.
 */
const assertNoAppointmentConflicts = async (profile, date, proposedException) => {
  const appointments = await Appointment.find({
    doctorId: profile._id,
    date,
    status: 'CONFIRMED',
    startAt: { $gt: new Date() },
  });

  if (appointments.length === 0) {
    return;
  }

  const availability = await Availability.findOne({ doctorId: profile._id });
  const weekly = availability ? availability.weekly : [];
  const ranges = resolveDayRanges(weekly, proposedException, getDayOfWeek(date));

  const conflicts = appointments
    .filter(
      (appointment) =>
        !isRangeCovered(appointment.startMinutes, appointment.endMinutes, ranges),
    )
    .map((appointment) => ({
      appointmentId: appointment._id.toString(),
      date: appointment.date,
      startMinutes: appointment.startMinutes,
      endMinutes: appointment.endMinutes,
    }));

  if (conflicts.length > 0) {
    throw new ApiError(
      409,
      'This schedule change conflicts with confirmed appointments. Reschedule or cancel them first.',
      'SCHEDULE_CONFLICT',
      conflicts,
    );
  }
};

export const listExceptions = async (userId, { from, to } = {}) => {
  const profile = await getDoctorProfileForUser(userId);
  const timezone = assertDoctorTimezone(profile);
  const fromDate = from || getTodayInTimeZone(timezone);
  const toDate = to || null;

  if (toDate && toDate < fromDate) {
    throw new ApiError(400, 'to must not be earlier than from', 'INVALID_DATE_RANGE');
  }

  const filter = { doctorId: profile._id, date: { $gte: fromDate } };
  if (toDate) {
    filter.date.$lte = toDate;
  }

  const exceptions = await ScheduleException.find(filter).sort({ date: 1 });
  return exceptions.map(serializeException);
};

export const createException = async (userId, payload, actor, meta = {}) => {
  const profile = await getDoctorProfileForUser(userId);
  assertDoctorTimezone(profile);

  const existing = await ScheduleException.findOne({
    doctorId: profile._id,
    date: payload.date,
  });
  if (existing) {
    throw new ApiError(
      409,
      'A schedule exception already exists for this date. Update it instead.',
      'EXCEPTION_EXISTS',
    );
  }

  const normalized = normalizeExceptionInput(payload);
  assertExceptionShape(normalized);
  await assertNoAppointmentConflicts(profile, payload.date, normalized);

  const exception = await ScheduleException.create({
    doctorId: profile._id,
    date: payload.date,
    fullDayLeave: normalized.fullDayLeave,
    customRanges: normalized.customRanges,
    unavailableRanges: normalized.unavailableRanges,
    note: payload.note || '',
    createdBy: actor._id,
  });

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'SCHEDULE_EXCEPTION_CREATED',
    targetType: 'ScheduleException',
    targetId: exception._id,
    metadata: {
      doctorId: profile._id.toString(),
      date: exception.date,
      fullDayLeave: exception.fullDayLeave,
    },
    ip: meta.ip,
  });

  return serializeException(exception);
};

export const updateException = async (userId, exceptionId, payload, actor, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(exceptionId)) {
    throw new ApiError(400, 'Invalid exception ID format', 'INVALID_IDENTIFIER');
  }

  const profile = await getDoctorProfileForUser(userId);
  assertDoctorTimezone(profile);

  const exception = await ScheduleException.findOne({
    _id: exceptionId,
    doctorId: profile._id,
  });
  if (!exception) {
    throw new ApiError(404, 'Schedule exception not found', 'EXCEPTION_NOT_FOUND');
  }

  const merged = {
    fullDayLeave:
      payload.fullDayLeave !== undefined ? payload.fullDayLeave : exception.fullDayLeave,
    customRanges:
      payload.customRanges !== undefined
        ? normalizeRanges(payload.customRanges, 'Custom availability ranges')
        : exception.customRanges.map((range) => ({
            startMinutes: range.startMinutes,
            endMinutes: range.endMinutes,
          })),
    unavailableRanges:
      payload.unavailableRanges !== undefined
        ? normalizeRanges(payload.unavailableRanges, 'Unavailable blocks')
        : exception.unavailableRanges.map((range) => ({
            startMinutes: range.startMinutes,
            endMinutes: range.endMinutes,
          })),
  };

  if (merged.fullDayLeave) {
    merged.customRanges = [];
    merged.unavailableRanges = [];
  }

  assertExceptionShape(merged);
  await assertNoAppointmentConflicts(profile, exception.date, merged);

  exception.fullDayLeave = merged.fullDayLeave;
  exception.customRanges = merged.customRanges;
  exception.unavailableRanges = merged.unavailableRanges;
  if (payload.note !== undefined) {
    exception.note = payload.note;
  }
  await exception.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'SCHEDULE_EXCEPTION_UPDATED',
    targetType: 'ScheduleException',
    targetId: exception._id,
    metadata: { doctorId: profile._id.toString(), date: exception.date },
    ip: meta.ip,
  });

  return serializeException(exception);
};

export const deleteException = async (userId, exceptionId, actor, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(exceptionId)) {
    throw new ApiError(400, 'Invalid exception ID format', 'INVALID_IDENTIFIER');
  }

  const profile = await getDoctorProfileForUser(userId);
  const exception = await ScheduleException.findOneAndDelete({
    _id: exceptionId,
    doctorId: profile._id,
  });
  if (!exception) {
    throw new ApiError(404, 'Schedule exception not found', 'EXCEPTION_NOT_FOUND');
  }

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'SCHEDULE_EXCEPTION_DELETED',
    targetType: 'ScheduleException',
    targetId: exception._id,
    metadata: { doctorId: profile._id.toString(), date: exception.date },
    ip: meta.ip,
  });

  return { id: exception._id.toString(), deleted: true };
};
