import mongoose from 'mongoose';
import { timeRangeSchema } from './range.schema.js';

/**
 * A date-specific change to a doctor's recurring availability.
 *
 * - fullDayLeave: the doctor is unavailable for the whole date.
 * - customRanges: replaces the recurring availability for this date.
 * - unavailableRanges: blocks parts of the (recurring or custom) availability.
 *
 * At most one exception document exists per doctor and date.
 */
const scheduleExceptionSchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
      index: true,
    },
    date: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format'],
    },
    fullDayLeave: {
      type: Boolean,
      default: false,
    },
    customRanges: {
      type: [timeRangeSchema],
      default: [],
    },
    unavailableRanges: {
      type: [timeRangeSchema],
      default: [],
    },
    note: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

scheduleExceptionSchema.index({ doctorId: 1, date: 1 }, { unique: true });
scheduleExceptionSchema.index({ doctorId: 1, date: 1, fullDayLeave: 1 });

const ScheduleException = mongoose.model('ScheduleException', scheduleExceptionSchema);

export default ScheduleException;
