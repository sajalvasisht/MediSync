import mongoose from 'mongoose';

export const VERIFICATION_STATUS = Object.freeze({
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

export const CONSULT_TYPES = ['Video', 'Audio', 'Chat'];

const doctorProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    specialty: {
      type: String,
      required: [true, 'Medical specialty is required'],
      trim: true,
      maxlength: 100,
      index: true,
    },
    city: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
      index: true,
    },
    language: {
      type: [String],
      default: ['English'],
    },
    fee: {
      type: Number,
      required: true,
      min: [0, 'Consultation fee cannot be negative'],
      default: 500,
      index: true,
    },
    rating: {
      type: Number,
      min: 0,
      max: 5,
      default: 0,
    },
    reviewCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    yearsExp: {
      type: Number,
      min: 0,
      max: 80,
      default: 0,
    },
    education: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    hospital: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    avatar: {
      type: String,
      trim: true,
      default: '',
    },
    consultType: {
      type: [String],
      enum: CONSULT_TYPES,
      default: ['Video'],
    },
    licenseNumber: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    verificationStatus: {
      type: String,
      enum: Object.values(VERIFICATION_STATUS),
      default: VERIFICATION_STATUS.PENDING,
      index: true,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verificationNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    isAvailable: {
      type: Boolean,
      default: true,
      index: true,
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Asia/Kolkata',
    },
    consultationDurationMinutes: {
      type: Number,
      min: 5,
      max: 120,
      default: 30,
    },
    bufferMinutes: {
      type: Number,
      min: 0,
      max: 60,
      default: 5,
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

doctorProfileSchema.index({ verificationStatus: 1, isAvailable: 1, specialty: 1, city: 1, fee: 1 });
doctorProfileSchema.index({ rating: -1, reviewCount: -1 });

const DoctorProfile = mongoose.model('DoctorProfile', doctorProfileSchema);

export default DoctorProfile;
