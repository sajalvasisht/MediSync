import Appointment from '../modules/appointments/appointment.model.js';
import Availability from '../modules/scheduling/availability.model.js';
import ScheduleException from '../modules/scheduling/scheduleException.model.js';

/**
 * Build the indexes used by the scheduling module.
 *
 * `autoIndex` is disabled in production deployments, so the critical uniqueness
 * guards (one availability document per doctor, one exception per doctor and
 * date, and one appointment per doctor per start instant) are created explicitly
 * at startup rather than relying on a developer default.
 */
export const ensureSchedulingIndexes = async () => {
  await Promise.all([
    Availability.init(),
    ScheduleException.init(),
    Appointment.init(),
  ]);
};
