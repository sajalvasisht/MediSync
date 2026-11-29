import mongoose from 'mongoose';

export const APPOINTMENT_STATUS = Object.freeze({
  HELD: 'HELD',
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
  NO_SHOW: 'NO_SHOW',
  EXPIRED: 'EXPIRED',
});

export const APPOINTMENT_STATUS_VALUES = Object.values(APPOINTMENT_STATUS);

export const ACTIVE_APPOINTMENT_STATUSES = [
  APPOINTMENT_STATUS.HELD,
  APPOINTMENT_STATUS.CONFIRMED,
];

/**
 * Valid lifecycle transitions. Terminal states have no outgoing transitions.
 */
export const STATUS_TRANSITIONS = Object.freeze({
  HELD: ['CONFIRMED', 'CANCELLED', 'EXPIRED'],
  CONFIRMED: ['CANCELLED', 'COMPLETED', 'NO_SHOW'],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
  EXPIRED: [],
});

const rescheduleEntrySchema = new mongoose.Schema(
  {
    fromDate: { type: String, required: true },
    fromStartMinutes: { type: Number, required: true },
    fromStartAt: { type: Date, required: true },
    fromEndAt: { type: Date, required: true },
    toDate: { type: String, required: true },
    toStartMinutes: { type: Number, required: true },
    toStartAt: { type: Date, required: true },
    toEndAt: { type: Date, required: true },
    rescheduledAt: { type: Date, required: true },
    rescheduledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { _id: false },
);

const appointmentSchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
      index: true,
    },
    doctorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    // Calendar date and wall-clock minutes in the doctor's timezone.
    date: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format'],
    },
    startMinutes: {
      type: Number,
      required: true,
      min: 0,
      max: 1439,
    },
    endMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 1440,
    },
    // Absolute instants used for overlap checks and reminders.
    startAt: {
      type: Date,
      required: true,
    },
    endAt: {
      type: Date,
      required: true,
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
    },
    // Snapshot of the doctor's slot settings at booking time.
    durationMinutes: {
      type: Number,
      required: true,
      min: 5,
      max: 120,
    },
    bufferMinutes: {
      type: Number,
      required: true,
      min: 0,
      max: 60,
    },
    status: {
      type: String,
      enum: APPOINTMENT_STATUS_VALUES,
      default: APPOINTMENT_STATUS.HELD,
      index: true,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    cancelReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    expiredAt: {
      type: Date,
      default: null,
    },
    rescheduleHistory: {
      type: [rescheduleEntrySchema],
      default: [],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Query paths for patient/doctor history and slot exclusion.
appointmentSchema.index({ patientId: 1, startAt: -1 });
appointmentSchema.index({ doctorUserId: 1, startAt: -1 });
appointmentSchema.index({ doctorId: 1, date: 1, startAt: 1 });

// Database-level guard: one live appointment per doctor per exact start instant.
// Overlapping (but not identical) starts are prevented by the per-doctor booking
// lock in bookingLock.service.js, which serializes check-then-create operations.
appointmentSchema.index(
  { doctorId: 1, startAt: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ACTIVE_APPOINTMENT_STATUSES } },
    name: 'uniq_active_doctor_start',
  },
);

// Supports lazy expiry sweeps of abandoned holds.
appointmentSchema.index({ status: 1, expiresAt: 1 });

const Appointment = mongoose.model('Appointment', appointmentSchema);

export default Appointment;
