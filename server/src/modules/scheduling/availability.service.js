import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { isValidTimeZone } from '../../utils/time.js';
import Availability from './availability.model.js';
import ScheduleException from './scheduleException.model.js';
import DoctorProfile, { VERIFICATION_STATUS } from '../users/doctorProfile.model.js';
import { ROLES } from '../users/user.model.js';
import Appointment from '../appointments/appointment.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import {
  findScheduleConflicts,
  normalizeWeekly,
  weeklyToOutput,
} from './schedule.utils.js';

const assertObjectId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(400, `Invalid ${label} format`, 'INVALID_IDENTIFIER');
  }
};

export const getDoctorProfileForUser = async (userId, session = null) => {
  const query = DoctorProfile.findOne({ userId });
  if (session) {
    query.session(session);
  }
  const profile = await query;
  if (!profile) {
    throw new ApiError(404, 'Doctor profile not found', 'DOCTOR_PROFILE_NOT_FOUND');
  }
  return profile;
};

export const getDoctorProfileById = async (doctorId) => {
  assertObjectId(doctorId, 'doctor ID');
  const profile = await DoctorProfile.findById(doctorId);
  if (!profile) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }
  return profile;
};

export const canViewDoctorSchedule = (profile, requester) => {
  if (profile.verificationStatus === VERIFICATION_STATUS.VERIFIED) {
    return true;
  }
  if (!requester) {
    return false;
  }
  return (
    requester.role === ROLES.ADMIN ||
    (profile.userId && profile.userId.toString() === requester.id)
  );
};

export const assertDoctorTimezone = (profile) => {
  if (!isValidTimeZone(profile.timezone)) {
    throw new ApiError(
      400,
      `Doctor timezone is not valid: ${profile.timezone}`,
      'INVALID_TIMEZONE',
    );
  }
  return profile.timezone;
};

const serializeAvailability = (profile, availability) => ({
  doctorId: profile._id.toString(),
  timezone: profile.timezone,
  consultationDurationMinutes: profile.consultationDurationMinutes,
  bufferMinutes: profile.bufferMinutes,
  weekly: weeklyToOutput(availability ? availability.weekly : []),
  updatedAt: availability ? availability.updatedAt : null,
});

/**
 * Confirmed future appointments that would no longer fit the proposed weekly pattern.
 */
const findWeeklyUpdateConflicts = async (profile, weekly) => {
  const upcoming = await Appointment.find({
    doctorId: profile._id,
    status: 'CONFIRMED',
    startAt: { $gt: new Date() },
  });

  if (upcoming.length === 0) {
    return [];
  }

  const dates = [...new Set(upcoming.map((appointment) => appointment.date))];
  const exceptions = await ScheduleException.find({
    doctorId: profile._id,
    date: { $in: dates },
  });
  const exceptionsByDate = new Map(
    exceptions.map((exception) => [exception.date, exception]),
  );

  return findScheduleConflicts({
    appointments: upcoming,
    weekly,
    exceptionsByDate,
  });
};

export const getAvailabilityForDoctor = async (doctorId, requester = null) => {
  const profile = await getDoctorProfileById(doctorId);
  if (!canViewDoctorSchedule(profile, requester)) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }

  const availability = await Availability.findOne({ doctorId: profile._id });
  return serializeAvailability(profile, availability);
};

export const getMyAvailability = async (userId) => {
  const profile = await getDoctorProfileForUser(userId);
  const availability = await Availability.findOne({ doctorId: profile._id });
  return serializeAvailability(profile, availability);
};

export const updateMyAvailability = async (userId, payload, actor, meta = {}) => {
  const profile = await getDoctorProfileForUser(userId);
  const timezone = assertDoctorTimezone(profile);
  const weekly = normalizeWeekly(payload.weekly);
  const serializedWeekly = weeklyToOutput(weekly);

  const conflicts = await findWeeklyUpdateConflicts(profile, weekly);
  if (conflicts.length > 0) {
    throw new ApiError(
      409,
      'These confirmed appointments would fall outside the new availability. Reschedule or cancel them first.',
      'SCHEDULE_CONFLICT',
      conflicts,
    );
  }

  const availability = await Availability.findOneAndUpdate(
    { doctorId: profile._id },
    {
      $set: {
        weekly,
        updatedBy: actor._id,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'AVAILABILITY_UPDATED',
    targetType: 'DoctorProfile',
    targetId: profile._id,
    metadata: { timezone, days: serializedWeekly.length },
    ip: meta.ip,
  });

  return serializeAvailability(profile, availability);
};
