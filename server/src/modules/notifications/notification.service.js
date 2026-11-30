import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import NotificationLog from './notificationLog.model.js';

let customTransport = null;
const sentBuffer = [];

const createTransport = () => {
  if (customTransport) {
    return customTransport;
  }

  if (env.smtpHost) {
    return nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: env.smtpUser
        ? {
            user: env.smtpUser,
            pass: env.smtpPassword,
          }
        : undefined,
    });
  }

  // Safe JSON transport when SMTP is not configured (dev/test)
  return nodemailer.createTransport({
    jsonTransport: true,
  });
};

/**
 * Test helper to override mail transport or inspect sent messages in tests.
 */
export const setNotificationTransport = (transport) => {
  customTransport = transport;
};

export const getSentNotifications = () => [...sentBuffer];
export const clearSentNotifications = () => {
  sentBuffer.length = 0;
};

/**
 * Send an email notification with deduplication and non-blocking error handling.
 * Never includes sensitive medical content (diagnoses, clinical notes, prescriptions).
 */
export const sendNotificationEmail = async ({
  dedupKey,
  eventType,
  recipientUserId,
  to,
  subject,
  text,
}) => {
  if (!to || !recipientUserId || !dedupKey) {
    return { status: 'SKIPPED' };
  }

  try {
    const existing = await NotificationLog.findOne({ dedupKey }).lean();
    if (existing && existing.status === 'SENT') {
      return { status: 'SKIPPED', reason: 'DUPLICATE' };
    }

    const transporter = createTransport();
    const mailOptions = {
      from: env.smtpFrom,
      to,
      subject,
      text,
    };

    await transporter.sendMail(mailOptions);

    if (env.isTest) {
      sentBuffer.push({ dedupKey, eventType, recipientUserId: String(recipientUserId), to, subject, text });
    }

    await NotificationLog.findOneAndUpdate(
      { dedupKey },
      {
        $set: {
          channel: 'EMAIL',
          eventType,
          recipientUserId,
          status: 'SENT',
          errorMessage: '',
          sentAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );

    return { status: 'SENT' };
  } catch (err) {
    console.error(`[Notifications] Failed to send ${eventType}: ${err.message}`);
    try {
      await NotificationLog.findOneAndUpdate(
        { dedupKey },
        {
          $set: {
            channel: 'EMAIL',
            eventType,
            recipientUserId,
            status: 'FAILED',
            errorMessage: err.message,
          },
        },
        { upsert: true },
      );
    } catch {
      // Ignore secondary logging error
    }
    return { status: 'FAILED', error: err.message };
  }
};

export const notifyAppointmentConfirmed = async ({ appointment, patient, doctor }) => {
  const results = [];
  if (patient?.email) {
    results.push(
      await sendNotificationEmail({
        dedupKey: `appt:confirmed:patient:${appointment._id}`,
        eventType: 'APPOINTMENT_CONFIRMED',
        recipientUserId: patient._id,
        to: patient.email,
        subject: 'MediSync: Appointment Confirmed',
        text: `Hello ${patient.name || 'Patient'}, your appointment on ${appointment.date} at ${appointment.timezone} is confirmed.`,
      }),
    );
  }
  if (doctor?.email) {
    results.push(
      await sendNotificationEmail({
        dedupKey: `appt:confirmed:doctor:${appointment._id}`,
        eventType: 'APPOINTMENT_CONFIRMED',
        recipientUserId: doctor._id,
        to: doctor.email,
        subject: 'MediSync: New Confirmed Appointment',
        text: `Hello Dr. ${doctor.name || ''}, you have a confirmed appointment on ${appointment.date} (${appointment.timezone}).`,
      }),
    );
  }
  return results;
};

export const notifyAppointmentCancelled = async ({ appointment, patient, doctor }) => {
  const results = [];
  if (patient?.email) {
    results.push(
      await sendNotificationEmail({
        dedupKey: `appt:cancelled:patient:${appointment._id}`,
        eventType: 'APPOINTMENT_CANCELLED',
        recipientUserId: patient._id,
        to: patient.email,
        subject: 'MediSync: Appointment Cancelled',
        text: `Hello ${patient.name || 'Patient'}, your appointment on ${appointment.date} has been cancelled.`,
      }),
    );
  }
  if (doctor?.email) {
    results.push(
      await sendNotificationEmail({
        dedupKey: `appt:cancelled:doctor:${appointment._id}`,
        eventType: 'APPOINTMENT_CANCELLED',
        recipientUserId: doctor._id,
        to: doctor.email,
        subject: 'MediSync: Appointment Cancelled',
        text: `Hello Dr. ${doctor.name || ''}, the appointment scheduled on ${appointment.date} has been cancelled.`,
      }),
    );
  }
  return results;
};

export const notifyAppointmentReminder = async ({ appointment, patient, doctor }) => {
  const results = [];
  if (patient?.email) {
    results.push(
      await sendNotificationEmail({
        dedupKey: `appt:reminder:patient:${appointment._id}`,
        eventType: 'APPOINTMENT_REMINDER',
        recipientUserId: patient._id,
        to: patient.email,
        subject: 'MediSync: Upcoming Appointment Reminder',
        text: `Hello ${patient.name || 'Patient'}, this is a reminder for your upcoming appointment on ${appointment.date}.`,
      }),
    );
  }
  if (doctor?.email) {
    results.push(
      await sendNotificationEmail({
        dedupKey: `appt:reminder:doctor:${appointment._id}`,
        eventType: 'APPOINTMENT_REMINDER',
        recipientUserId: doctor._id,
        to: doctor.email,
        subject: 'MediSync: Upcoming Appointment Reminder',
        text: `Hello Dr. ${doctor.name || ''}, you have an upcoming appointment on ${appointment.date}.`,
      }),
    );
  }
  return results;
};

export const notifyPrescriptionReady = async ({ prescription, patient }) => {
  if (!patient?.email) return null;
  return sendNotificationEmail({
    dedupKey: `rx:ready:${prescription._id}`,
    eventType: 'PRESCRIPTION_READY',
    recipientUserId: patient._id,
    to: patient.email,
    subject: 'MediSync: New Prescription Available',
    text: `Hello ${patient.name || 'Patient'}, a new prescription is available in your MediSync account.`,
  });
};
