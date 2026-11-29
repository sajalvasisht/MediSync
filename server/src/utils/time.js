/**
 * Timezone and calendar helpers for scheduling.
 *
 * All scheduling math is done in the doctor's local timezone, while appointment
 * timestamps are persisted as UTC instants. We intentionally avoid a date library
 * and rely on Intl, which is available in every supported Node.js runtime.
 */

const formatterCache = new Map();

const getFormatter = (timeZone) => {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
};

export const isValidTimeZone = (timeZone) => {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') {
    return false;
  }
  try {
    getFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
};

/**
 * Parse a YYYY-MM-DD calendar date and verify it is a real date.
 */
export const parseDateString = (value) => {
  if (typeof value !== 'string') {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
};

export const isValidDateString = (value) => parseDateString(value) !== null;

const pad = (value) => String(value).padStart(2, '0');

export const formatDateString = (year, month, day) =>
  `${year}-${pad(month)}-${pad(day)}`;

export const dateStringFromParts = (parts) =>
  formatDateString(parts.year, parts.month, parts.day);

/**
 * Add whole days to a calendar date without DST drift.
 */
export const addDays = (dateString, days) => {
  const parsed = parseDateString(dateString);
  if (!parsed) {
    throw new Error(`Invalid date string: ${dateString}`);
  }
  const shifted = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days));
  return formatDateString(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
};

/**
 * 0 = Sunday ... 6 = Saturday, based on the calendar date (not a timezone instant).
 */
export const getDayOfWeek = (dateString) => {
  const parsed = parseDateString(dateString);
  if (!parsed) {
    throw new Error(`Invalid date string: ${dateString}`);
  }
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
};

export const timeStringToMinutes = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
};

export const minutesToTimeString = (minutes) =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

export const getZonedParts = (date, timeZone) => {
  const parts = getFormatter(timeZone).formatToParts(date);
  const result = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      result[part.type] = Number(part.value);
    }
  }
  return {
    year: result.year,
    month: result.month,
    day: result.day,
    hour: result.hour,
    minute: result.minute,
    second: result.second,
  };
};

/**
 * Milliseconds that local time in `timeZone` is ahead of UTC at `date`.
 */
export const getTimeZoneOffsetMs = (date, timeZone) => {
  const parts = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
};

/**
 * Convert a wall-clock time in a specific timezone to a UTC Date.
 * Returns null for nonexistent local times (the DST spring-forward gap).
 */
export const zonedWallTimeToUtc = (dateString, minutes, timeZone) => {
  const parsed = parseDateString(dateString);
  if (!parsed || !Number.isInteger(minutes) || minutes < 0 || minutes > 1439) {
    return null;
  }

  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const base = Date.UTC(parsed.year, parsed.month - 1, parsed.day, hour, minute);

  let candidate = base - getTimeZoneOffsetMs(new Date(base), timeZone);
  candidate = base - getTimeZoneOffsetMs(new Date(candidate), timeZone);

  const check = getZonedParts(new Date(candidate), timeZone);
  if (
    check.year !== parsed.year ||
    check.month !== parsed.month ||
    check.day !== parsed.day ||
    check.hour !== hour ||
    check.minute !== minute
  ) {
    return null;
  }

  return new Date(candidate);
};

export const getZonedDateString = (date, timeZone) => {
  const parts = getZonedParts(date, timeZone);
  return formatDateString(parts.year, parts.month, parts.day);
};

export const getZonedMinutes = (date, timeZone) => {
  const parts = getZonedParts(date, timeZone);
  return parts.hour * 60 + parts.minute;
};

export const getTodayInTimeZone = (timeZone, now = new Date()) =>
  getZonedDateString(now, timeZone);
