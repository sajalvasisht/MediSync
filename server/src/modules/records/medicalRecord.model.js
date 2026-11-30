import mongoose from 'mongoose';

export const RECORD_TYPES = Object.freeze({
  LAB_REPORT: 'LAB_REPORT',
  IMAGING: 'IMAGING',
  PRESCRIPTION: 'PRESCRIPTION',
  MEDICAL_HISTORY: 'MEDICAL_HISTORY',
  ALLERGY: 'ALLERGY',
  CLINICAL_NOTE: 'CLINICAL_NOTE',
  OTHER: 'OTHER',
});

export const RECORD_TYPE_VALUES = Object.values(RECORD_TYPES);

const fileMetaSchema = new mongoose.Schema(
  {
    storageKey: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    encrypted: { type: Boolean, default: true },
  },
  { _id: false },
);

const medicalRecordSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
      index: true,
    },
    recordType: {
      type: String,
      enum: RECORD_TYPE_VALUES,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    // Encrypted at rest via AES-256-GCM
    description: {
      type: String,
      default: '',
    },
    recordedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    allergies: {
      type: [String],
      default: [],
    },
    file: {
      type: fileMetaSchema,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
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

medicalRecordSchema.index({ patientId: 1, isDeleted: 1, recordedAt: -1 });
medicalRecordSchema.index({ patientId: 1, recordType: 1, recordedAt: -1 });

const MedicalRecord = mongoose.model('MedicalRecord', medicalRecordSchema);

export default MedicalRecord;
