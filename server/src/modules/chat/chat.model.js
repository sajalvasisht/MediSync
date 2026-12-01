import mongoose from 'mongoose';

const chatThreadSchema = new mongoose.Schema(
  {
    doctorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    patientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    lastMessageAt: {
      type: Date,
      default: null,
    },
    lastMessagePreviewLength: {
      type: Number,
      min: 0,
      default: 0,
    },
    unreadCountDoctor: {
      type: Number,
      min: 0,
      default: 0,
    },
    unreadCountPatient: {
      type: Number,
      min: 0,
      default: 0,
    },
    lastAppointmentAt: {
      type: Date,
      default: null,
    },
    closedAt: {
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

chatThreadSchema.index({ doctorUserId: 1, patientUserId: 1 }, { unique: true });
chatThreadSchema.index({ doctorUserId: 1, lastMessageAt: -1 });
chatThreadSchema.index({ patientUserId: 1, lastMessageAt: -1 });

const chatMessageSchema = new mongoose.Schema(
  {
    threadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ChatThread',
      required: true,
    },
    senderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    senderRole: {
      type: String,
      enum: ['DOCTOR', 'PATIENT'],
      required: true,
    },
    ciphertext: {
      type: String,
      required: true,
    },
    clientMessageId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    readAt: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        delete ret.ciphertext;
        return ret;
      },
    },
  },
);

chatMessageSchema.index({ threadId: 1, createdAt: -1 });
chatMessageSchema.index({ threadId: 1, senderUserId: 1, clientMessageId: 1 }, { unique: true });

export const ChatThread = mongoose.model('ChatThread', chatThreadSchema);
export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);
