import { ApiError } from '../../utils/ApiError.js';
import { minutesToTimeString, timeStringToMinutes } from '../../utils/time.js';

const MINUTES_IN_DAY = 1440;

/**
 * Convert validated { start, end } strings into sorted minute ranges and reject
 * invalid or overlapping ranges.
 */
export const normalizeRanges = (ranges = [], label = 'Time ranges') => {
  const normalized = ranges
    .map((range) => ({
      startMinutes: timeStringToMinutes(range.start),
      endMinutes: timeStringToMinutes(range.end),
    }))
    .sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);

  for (const range of normalized) {
    if (
      !Number.isInteger(range.startMinutes) ||
      !Number.isInteger(range.endMinutes) ||
      range.startMinutes < 0 ||
      range.endMinutes > MINUTES_IN_DAY ||
      range.startMinutes >= range.endMinutes
    ) {
      throw new ApiError(400, `${label} must have a start before the end`, 'INVALID_TIME_RANGE');
    }
  }

  for (let index = 1; index < normalized.length; index += 1) {
    const previous = normalized[index - 1];
    const current = normalized[index];
    if (current.startMinutes < previous.endMinutes) {
      throw new ApiError(
        400,
        `${label} overlap between ${minutesToTimeString(previous.startMinutes)}-${minutesToTimeString(
          previous.endMinutes,
        )} and ${minutesToTimeString(current.startMinutes)}-${minutesToTimeString(current.endMinutes)}`,
        'OVERLAPPING_TIME_RANGES',
      );
    }
  }

  return normalized;
};

export const normalizeWeekly = (weekly = []) => {
  return [...weekly]
    .map((day) => ({
      dayOfWeek: day.dayOfWeek,
      ranges: normalizeRanges(day.ranges || [], `Ranges for weekday ${day.dayOfWeek}`),
    }))
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek);
};

export const rangesToOutput = (ranges = []) =>
  ranges.map((range) => ({
    start: minutesToTimeString(range.startMinutes),
    end: minutesToTimeString(range.endMinutes),
  }));

export const weeklyToOutput = (weekly = []) =>
  [...weekly]
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
    .map((day) => ({
      dayOfWeek: day.dayOfWeek,
      ranges: rangesToOutput(day.ranges),
    }));

/**
 * Remove blocked intervals from a set of available intervals.
 */
export const subtractRanges = (baseRanges = [], blocks = []) => {
  if (blocks.length === 0) {
    return [...baseRanges];
  }

  const sortedBlocks = [...blocks].sort((a, b) => a.startMinutes - b.startMinutes);
  let result = [...baseRanges];

  for (const block of sortedBlocks) {
    const next = [];
    for (const range of result) {
      // No overlap: keep as is.
      if (block.endMinutes <= range.startMinutes || block.startMinutes >= range.endMinutes) {
        next.push(range);
        continue;
      }
      if (block.startMinutes > range.startMinutes) {
        next.push({ startMinutes: range.startMinutes, endMinutes: block.startMinutes });
      }
      if (block.endMinutes < range.endMinutes) {
        next.push({ startMinutes: block.endMinutes, endMinutes: range.endMinutes });
      }
    }
    result = next;
  }

  return result.sort((a, b) => a.startMinutes - b.startMinutes);
};

/**
 * Effective availability for one date, applying a schedule exception if present.
 */
export const resolveDayRanges = (weekly = [], exception = null, dayOfWeek) => {
  if (exception && exception.fullDayLeave) {
    return [];
  }

  let baseRanges;
  if (exception && exception.customRanges && exception.customRanges.length > 0) {
    baseRanges = exception.customRanges;
  } else {
    const day = weekly.find((entry) => entry.dayOfWeek === dayOfWeek);
    baseRanges = day ? day.ranges : [];
  }

  return subtractRanges(baseRanges, exception ? exception.unavailableRanges : []);
};

/**
 * True when [startMinutes, endMinutes) fits entirely inside one available range.
 */
export const isRangeCovered = (startMinutes, endMinutes, ranges = []) =>
  ranges.some(
    (range) => range.startMinutes <= startMinutes && range.endMinutes >= endMinutes,
  );

/**
 * Find confirmed appointments that would fall outside the supplied schedule.
 */
export const findScheduleConflicts = ({ appointments, weekly, exceptionsByDate }) => {
  const conflicts = [];

  for (const appointment of appointments) {
    if (appointment.status !== 'CONFIRMED') {
      continue;
    }
    const exception = exceptionsByDate.get(appointment.date) || null;
    const dayOfWeek = new Date(`${appointment.date}T00:00:00.000Z`).getUTCDay();
    const ranges = resolveDayRanges(weekly, exception, dayOfWeek);
    if (!isRangeCovered(appointment.startMinutes, appointment.endMinutes, ranges)) {
      conflicts.push({
        appointmentId: appointment._id.toString(),
        date: appointment.date,
        start: minutesToTimeString(appointment.startMinutes),
        end: minutesToTimeString(appointment.endMinutes),
      });
    }
  }

  return conflicts;
};
