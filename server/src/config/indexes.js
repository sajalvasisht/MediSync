import Appointment from '../modules/appointments/appointment.model.js';
import BookingLock from '../modules/appointments/bookingLock.model.js';
import Consultation from '../modules/consultations/consultation.model.js';
import NotificationLog from '../modules/notifications/notificationLog.model.js';
import Payment from '../modules/payments/payment.model.js';
import Prescription from '../modules/prescriptions/prescription.model.js';
import MedicalRecord from '../modules/records/medicalRecord.model.js';
import Availability from '../modules/scheduling/availability.model.js';
import ScheduleException from '../modules/scheduling/scheduleException.model.js';

/**
 * Build the indexes used by scheduling, booking, consultations, records, prescriptions, and payments.
 */
export const ensureSchedulingIndexes = async () => {
  await Promise.all([
    Availability.init(),
    ScheduleException.init(),
    Appointment.init(),
    BookingLock.init(),
    Consultation.init(),
    MedicalRecord.init(),
    Prescription.init(),
    Payment.init(),
    NotificationLog.init(),
  ]);
};
