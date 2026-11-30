import mongoose from 'mongoose';

const notificationLogSchema = new mongoose.Schema(
  {
    dedupKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    channel: {
      type: String,
      enum: ['EMAIL', 'SMS'],
      default: 'EMAIL',
    },
    eventType: {
      type: String,
      required: true,
      index: true,
    },
    recipientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['SENT', 'SKIPPED', 'FAILED'],
      default: 'SENT',
    },
    errorMessage: {
      type: String,
      default: '',
    },
    sentAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  },
);

const NotificationLog = mongoose.model('NotificationLog', notificationLogSchema);

export default NotificationLog;
