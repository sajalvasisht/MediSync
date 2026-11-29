import mongoose from 'mongoose';

/**
 * A half-open time range [startMinutes, endMinutes) expressed as minutes from
 * midnight in the doctor's own timezone.
 */
export const timeRangeSchema = new mongoose.Schema(
  {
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
  },
  { _id: false },
);

export const weeklyDaySchema = new mongoose.Schema(
  {
    dayOfWeek: {
      type: Number,
      required: true,
      min: 0,
      max: 6,
    },
    ranges: {
      type: [timeRangeSchema],
      default: [],
    },
  },
  { _id: false },
);
