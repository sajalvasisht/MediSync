import Appointment from '../modules/appointments/appointment.model.js';
import BookingLock from '../modules/appointments/bookingLock.model.js';
import Availability from '../modules/scheduling/availability.model.js';
import ScheduleException from '../modules/scheduling/scheduleException.model.js';

/**
 * Build the indexes used by the scheduling and booking modules.
 *
 * `autoIndex` is disabled in production deployments, so the critical uniqueness
 * guards (one appointment per doctor per start instant, one availability document
 * per doctor, one exception per doctor and date, and one booking lock per doctor)
 * are created explicitly at startup rather than relying on a developer default.
 */
export const ensureSchedulingIndexes = async () => {
  await Promise.all([
    Availability.init(),
    ScheduleException.init(),
    Appointment.init(),
    BookingLock.init(),
  ]);
};
