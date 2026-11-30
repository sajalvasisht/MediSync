import mongoose from 'mongoose';

export const CONSULTATION_STATUS = Object.freeze({
  WAITING: 'WAITING',
  ACTIVE: 'ACTIVE',
  ENDED: 'ENDED',
  CANCELLED: 'CANCELLED',
});

export const CONSULTATION_STATUS_VALUES = Object.values(CONSULTATION_STATUS);

const participantSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      required: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    leftAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false },
);

const consultationSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      unique: true,
      index: true,
    },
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
    roomId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: CONSULTATION_STATUS_VALUES,
      default: CONSULTATION_STATUS.WAITING,
      index: true,
    },
    waitingRoom: {
      patientWaiting: { type: Boolean, default: false },
      doctorReady: { type: Boolean, default: false },
      admittedAt: { type: Date, default: null },
    },
    participants: {
      type: [participantSchema],
      default: [],
    },
    startedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    clinicalSummary: {
      type: String,
      default: '',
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

consultationSchema.index({ patientId: 1, createdAt: -1 });
consultationSchema.index({ doctorUserId: 1, createdAt: -1 });

const Consultation = mongoose.model('Consultation', consultationSchema);

export default Consultation;
