import { ApiError } from '../../utils/ApiError.js';
import {
  addDays,
  getTodayInTimeZone,
  minutesToTimeString,
  zonedWallTimeToUtc,
} from '../../utils/time.js';
import Availability from './availability.model.js';
import ScheduleException from './scheduleException.model.js';
import Appointment from '../appointments/appointment.model.js';
import {
  assertDoctorTimezone,
  canViewDoctorSchedule,
  getDoctorProfileById,
} from './availability.service.js';
import { resolveDayRanges } from './schedule.utils.js';

const MAX_RANGE_DAYS = 31;

const activeAppointmentFilter = (now) => ({
  $or: [
    { status: 'CONFIRMED' },
    { status: 'HELD', expiresAt: { $gt: now } },
  ],
});

const loadAppointmentsForDate = async (doctorId, date, now, excludeAppointmentId = null) => {
  const filter = {
    doctorId,
    date,
    ...activeAppointmentFilter(now),
  };
  if (excludeAppointmentId) {
    filter._id = { $ne: excludeAppointmentId };
  }
  const appointments = await Appointment.find(filter).select('startAt endAt startMinutes endMinutes');
  return appointments.map((appointment) => ({
    startAt: appointment.startAt,
    endAt: appointment.endAt,
  }));
};

const buildSlots = ({ profile, date, weekly, exception, occupied, now }) => {
  const timezone = profile.timezone;
  const duration = profile.consultationDurationMinutes;
  const step = duration + profile.bufferMinutes;
  const dayOfWeek = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const ranges = resolveDayRanges(weekly, exception, dayOfWeek);
  const slots = [];

  for (const range of ranges) {
    for (
      let startMinutes = range.startMinutes;
      startMinutes + duration <= range.endMinutes;
      startMinutes += step
    ) {
      const endMinutes = startMinutes + duration;
      const startAt = zonedWallTimeToUtc(date, startMinutes, timezone);
      if (!startAt) {
        // Local wall time does not exist (DST spring-forward gap).
        continue;
      }

      if (startAt.getTime() <= now.getTime()) {
        continue;
      }

      const endAt = new Date(startAt.getTime() + duration * 60 * 1000);
      const overlaps = occupied.some(
        (appointment) =>
          appointment.startAt.getTime() < endAt.getTime() &&
          appointment.endAt.getTime() > startAt.getTime(),
      );
      if (overlaps) {
        continue;
      }

      slots.push({
        start: minutesToTimeString(startMinutes),
        end: minutesToTimeString(endMinutes),
        startMinutes,
        endMinutes,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
      });
    }
  }

  return slots;
};

/**
 * Slots for one specific date, loading its current schedule and bookings.
 * Used by the booking flow inside the per-doctor lock.
 */
export const buildSlotsForDoctorDate = async (
  profile,
  date,
  { now = new Date(), excludeAppointmentId = null } = {},
) => {
  const [availability, exception, occupied] = await Promise.all([
    Availability.findOne({ doctorId: profile._id }),
    ScheduleException.findOne({ doctorId: profile._id, date }),
    loadAppointmentsForDate(profile._id, date, now, excludeAppointmentId),
  ]);

  return buildSlots({
    profile,
    date,
    weekly: availability ? availability.weekly : [],
    exception,
    occupied,
    now,
  });
};

export const getAvailableSlots = async (doctorId, query = {}, requester = null) => {
  const profile = await getDoctorProfileById(doctorId);
  if (!canViewDoctorSchedule(profile, requester)) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }

  const timezone = assertDoctorTimezone(profile);
  const now = new Date();
  const today = getTodayInTimeZone(timezone, now);

  let from;
  let to;

  if (query.date) {
    from = query.date;
    to = query.date;
  } else {
    from = query.from || today;
    if (query.days) {
      to = addDays(from, query.days - 1);
    } else if (query.to) {
      to = query.to;
    } else {
      to = addDays(from, 13);
    }
  }

  if (to < from) {
    throw new ApiError(400, 'to must not be earlier than from', 'INVALID_DATE_RANGE');
  }

  const span = Math.round(
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) /
      (24 * 60 * 60 * 1000),
  );
  if (span > MAX_RANGE_DAYS - 1) {
    throw new ApiError(
      400,
      `Slot range cannot exceed ${MAX_RANGE_DAYS} days`,
      'DATE_RANGE_TOO_LARGE',
    );
  }

  const effectiveFrom = from < today ? today : from;
  if (to < today) {
    return {
      doctorId: profile._id.toString(),
      timezone,
      consultationDurationMinutes: profile.consultationDurationMinutes,
      bufferMinutes: profile.bufferMinutes,
      from: effectiveFrom,
      to,
      totalSlots: 0,
      days: [],
    };
  }

  const [availability, exceptions, appointments] = await Promise.all([
    Availability.findOne({ doctorId: profile._id }),
    ScheduleException.find({
      doctorId: profile._id,
      date: { $gte: effectiveFrom, $lte: to },
    }),
    Appointment.find({
      doctorId: profile._id,
      date: { $gte: effectiveFrom, $lte: to },
      ...activeAppointmentFilter(now),
    }).select('date startAt endAt'),
  ]);

  const weekly = availability ? availability.weekly : [];
  const exceptionsByDate = new Map(exceptions.map((exception) => [exception.date, exception]));
  const occupiedByDate = new Map();
  for (const appointment of appointments) {
    if (!occupiedByDate.has(appointment.date)) {
      occupiedByDate.set(appointment.date, []);
    }
    occupiedByDate.get(appointment.date).push({
      startAt: appointment.startAt,
      endAt: appointment.endAt,
    });
  }

  const days = [];
  let totalSlots = 0;

  for (let date = effectiveFrom; date <= to; date = addDays(date, 1)) {
    const slots = profile.isAvailable
      ? buildSlots({
          profile,
          date,
          weekly,
          exception: exceptionsByDate.get(date) || null,
          occupied: occupiedByDate.get(date) || [],
          now,
        })
      : [];
    totalSlots += slots.length;
    days.push({ date, slots });
  }

  return {
    doctorId: profile._id.toString(),
    timezone,
    consultationDurationMinutes: profile.consultationDurationMinutes,
    bufferMinutes: profile.bufferMinutes,
    from: effectiveFrom,
    to,
    totalSlots,
    days,
  };
};
