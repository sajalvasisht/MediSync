import mongoose from 'mongoose';
import { weeklyDaySchema } from './range.schema.js';

/**
 * One recurring weekly availability pattern per doctor.
 * Times are minutes from midnight in DoctorProfile.timezone.
 */
const availabilitySchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
      unique: true,
      index: true,
    },
    weekly: {
      type: [weeklyDaySchema],
      default: [],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

const Availability = mongoose.model('Availability', availabilitySchema);

export default Availability;
