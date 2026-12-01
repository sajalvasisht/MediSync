import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { decryptText, encryptText } from '../../utils/encryption.js';
import Appointment, { APPOINTMENT_STATUS } from '../appointments/appointment.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { sendNotificationEmail } from '../notifications/notification.service.js';
import { assertCanAccessPatientRecords } from '../records/records.service.js';
import DoctorProfile from '../users/doctorProfile.model.js';
import PatientProfile from '../users/patientProfile.model.js';
import User, { ROLES } from '../users/user.model.js';
import { ChatMessage, ChatThread } from './chat.model.js';

const FOLLOWUP_MS = () => env.chatFollowupDays * 24 * 60 * 60 * 1000;

const serializeMessage = (msg) => ({
  id: msg._id.toString(),
  threadId: msg.threadId.toString(),
  senderUserId: msg.senderUserId.toString(),
  senderRole: msg.senderRole,
  text: decryptText(msg.ciphertext),
  clientMessageId: msg.clientMessageId,
  readAt: msg.readAt || null,
  createdAt: msg.createdAt,
});

const getFollowupWindowState = async (doctorUserId, patientUserId) => {
  const now = new Date();
  const latestAppointment = await Appointment.findOne({
    doctorUserId,
    patientId: patientUserId,
    status: { $in: [APPOINTMENT_STATUS.CONFIRMED, APPOINTMENT_STATUS.COMPLETED] },
  })
    .sort({ endAt: -1 })
    .select('endAt status')
    .lean();

  if (!latestAppointment) {
    return { isOpen: false, lastAppointmentAt: null };
  }

  const upcomingConfirmed = await Appointment.exists({
    doctorUserId,
    patientId: patientUserId,
    status: APPOINTMENT_STATUS.CONFIRMED,
    endAt: { $gt: now },
  });

  const withinWindow =
    latestAppointment.endAt &&
    now.getTime() - new Date(latestAppointment.endAt).getTime() <= FOLLOWUP_MS();

  return {
    isOpen: Boolean(upcomingConfirmed || withinWindow),
    lastAppointmentAt: latestAppointment.endAt || null,
  };
};

export const assertThreadParticipant = async (actor, threadId) => {
  if (!actor || (actor.role !== ROLES.DOCTOR && actor.role !== ROLES.PATIENT)) {
    throw new ApiError(403, 'Only the doctor and patient in a thread may access chat', 'FORBIDDEN');
  }
  if (!mongoose.Types.ObjectId.isValid(threadId)) {
    throw new ApiError(400, 'Invalid thread ID format', 'INVALID_IDENTIFIER');
  }

  const thread = await ChatThread.findById(threadId);
  if (!thread) {
    throw new ApiError(404, 'Chat thread not found', 'THREAD_NOT_FOUND');
  }

  const actorId = actor._id.toString();
  const isDoctor = thread.doctorUserId.toString() === actorId;
  const isPatient = thread.patientUserId.toString() === actorId;

  if (!isDoctor && !isPatient) {
    throw new ApiError(403, 'You are not a participant in this chat thread', 'FORBIDDEN');
  }

  const doctorUser = await User.findById(thread.doctorUserId).select('isActive role');
  if (!doctorUser || !doctorUser.isActive || doctorUser.role !== ROLES.DOCTOR) {
    throw new ApiError(403, 'Doctor account is inactive', 'DOCTOR_INACTIVE');
  }

  return { thread, isDoctor, isPatient };
};

export const createOrGetThread = async (actor, { doctorUserId, patientUserId }, meta = {}) => {
  if (actor.role !== ROLES.PATIENT && actor.role !== ROLES.DOCTOR) {
    throw new ApiError(403, 'Only patients and doctors can start chat threads', 'FORBIDDEN');
  }

  let resolvedDoctorUserId;
  let resolvedPatientUserId;

  if (actor.role === ROLES.PATIENT) {
    if (!doctorUserId) {
      throw new ApiError(400, 'doctorUserId is required', 'VALIDATION_ERROR');
    }
    resolvedDoctorUserId = doctorUserId;
    resolvedPatientUserId = actor._id.toString();
  } else {
    if (!patientUserId) {
      throw new ApiError(400, 'patientUserId is required', 'VALIDATION_ERROR');
    }
    resolvedDoctorUserId = actor._id.toString();
    resolvedPatientUserId = patientUserId;
  }

  const [doctorUser, patientUser] = await Promise.all([
    User.findById(resolvedDoctorUserId).select('name role isActive'),
    User.findById(resolvedPatientUserId).select('name role isActive'),
  ]);

  if (!doctorUser || !doctorUser.isActive || doctorUser.role !== ROLES.DOCTOR) {
    throw new ApiError(404, 'Active doctor account not found', 'DOCTOR_NOT_FOUND');
  }
  if (!patientUser || !patientUser.isActive || patientUser.role !== ROLES.PATIENT) {
    throw new ApiError(404, 'Active patient account not found', 'PATIENT_NOT_FOUND');
  }

  // Reuse the records module's CONFIRMED/COMPLETED appointment relationship check
  await assertCanAccessPatientRecords(
    { _id: doctorUser._id, role: ROLES.DOCTOR },
    patientUser._id.toString(),
  );

  const windowState = await getFollowupWindowState(doctorUser._id, patientUser._id);

  let thread = await ChatThread.findOne({
    doctorUserId: doctorUser._id,
    patientUserId: patientUser._id,
  });

  let created = false;
  if (!thread) {
    thread = await ChatThread.create({
      doctorUserId: doctorUser._id,
      patientUserId: patientUser._id,
      lastAppointmentAt: windowState.lastAppointmentAt,
      closedAt: windowState.isOpen ? null : new Date(),
    });
    created = true;

    await recordAuditEvent({
      actorId: actor._id,
      actorRole: actor.role,
      action: 'CHAT_THREAD_CREATED',
      targetType: 'ChatThread',
      targetId: thread._id.toString(),
      metadata: {
        doctorUserId: doctorUser._id.toString(),
        patientUserId: patientUser._id.toString(),
      },
      ip: meta.ip,
    });
  } else {
    thread.lastAppointmentAt = windowState.lastAppointmentAt;
    thread.closedAt = windowState.isOpen ? null : thread.closedAt || new Date();
    await thread.save();
  }

  const [doctorProfile, patientProfile] = await Promise.all([
    DoctorProfile.findOne({ userId: doctorUser._id }).select('avatar specialty').lean(),
    PatientProfile.findOne({ userId: patientUser._id }).select('avatar').lean(),
  ]);

  const isCallerDoctor = actor.role === ROLES.DOCTOR;
  const otherUser = isCallerDoctor ? patientUser : doctorUser;
  const otherProfile = isCallerDoctor ? patientProfile : doctorProfile;

  return {
    created,
    thread: {
      id: thread._id.toString(),
      doctorUserId: thread.doctorUserId.toString(),
      patientUserId: thread.patientUserId.toString(),
      otherParticipant: {
        id: otherUser._id.toString(),
        name: otherUser.name,
        role: otherUser.role,
        avatar: otherProfile?.avatar || '',
        specialty: isCallerDoctor ? undefined : doctorProfile?.specialty || '',
      },
      lastMessageAt: thread.lastMessageAt,
      unreadCount: isCallerDoctor ? thread.unreadCountDoctor : thread.unreadCountPatient,
      isOpen: windowState.isOpen,
      lastAppointmentAt: windowState.lastAppointmentAt,
      createdAt: thread.createdAt,
    },
  };
};

export const listMyThreads = async (actor, { page = 1, limit = 20 } = {}) => {
  if (actor.role !== ROLES.PATIENT && actor.role !== ROLES.DOCTOR) {
    throw new ApiError(403, 'Only patients and doctors can access chat threads', 'FORBIDDEN');
  }

  const isCallerDoctor = actor.role === ROLES.DOCTOR;
  const filter = isCallerDoctor ? { doctorUserId: actor._id } : { patientUserId: actor._id };
  const skip = (page - 1) * limit;

  const [threads, total] = await Promise.all([
    ChatThread.find(filter)
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('doctorUserId', 'name role isActive')
      .populate('patientUserId', 'name role isActive')
      .lean(),
    ChatThread.countDocuments(filter),
  ]);

  const doctorIds = threads.map((t) => t.doctorUserId?._id).filter(Boolean);
  const patientIds = threads.map((t) => t.patientUserId?._id).filter(Boolean);

  const [doctorProfiles, patientProfiles] = await Promise.all([
    DoctorProfile.find({ userId: { $in: doctorIds } })
      .select('userId avatar specialty')
      .lean(),
    PatientProfile.find({ userId: { $in: patientIds } })
      .select('userId avatar')
      .lean(),
  ]);

  const docProfileMap = new Map(doctorProfiles.map((p) => [p.userId.toString(), p]));
  const patProfileMap = new Map(patientProfiles.map((p) => [p.userId.toString(), p]));

  const items = await Promise.all(
    threads.map(async (thread) => {
      const docUser = thread.doctorUserId;
      const patUser = thread.patientUserId;
      const docProf = docUser ? docProfileMap.get(docUser._id.toString()) : null;
      const patProf = patUser ? patProfileMap.get(patUser._id.toString()) : null;
      const otherUser = isCallerDoctor ? patUser : docUser;
      const windowState =
        docUser && patUser
          ? await getFollowupWindowState(docUser._id, patUser._id)
          : { isOpen: false, lastAppointmentAt: thread.lastAppointmentAt };

      return {
        id: thread._id.toString(),
        doctorUserId: docUser?._id?.toString() || '',
        patientUserId: patUser?._id?.toString() || '',
        otherParticipant: otherUser
          ? {
              id: otherUser._id.toString(),
              name: otherUser.name,
              role: otherUser.role,
              avatar: (isCallerDoctor ? patProf?.avatar : docProf?.avatar) || '',
              specialty: isCallerDoctor ? undefined : docProf?.specialty || '',
            }
          : null,
        lastMessageAt: thread.lastMessageAt,
        unreadCount: isCallerDoctor ? thread.unreadCountDoctor : thread.unreadCountPatient,
        isOpen: windowState.isOpen,
        lastAppointmentAt: windowState.lastAppointmentAt,
        createdAt: thread.createdAt,
      };
    }),
  );

  return {
    threads: items,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const getThreadMessages = async (actor, threadId, { before, limit = 30 } = {}, meta = {}) => {
  const { thread } = await assertThreadParticipant(actor, threadId);

  const query = { threadId: thread._id };
  if (before) {
    if (mongoose.Types.ObjectId.isValid(before)) {
      const anchor = await ChatMessage.findOne({ _id: before, threadId: thread._id })
        .select('createdAt _id')
        .lean();
      if (anchor) {
        query.$or = [
          { createdAt: { $lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, _id: { $lt: anchor._id } },
        ];
      }
    } else {
      const parsedDate = new Date(before);
      if (!Number.isNaN(parsedDate.getTime())) {
        query.createdAt = { $lt: parsedDate };
      }
    }
  }

  const rawMessages = await ChatMessage.find(query)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1);

  const hasMore = rawMessages.length > limit;
  const pageItems = hasMore ? rawMessages.slice(0, limit) : rawMessages;
  const messages = pageItems.map(serializeMessage);
  const windowState = await getFollowupWindowState(thread.doctorUserId, thread.patientUserId);

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'CHAT_HISTORY_FETCHED',
    targetType: 'ChatThread',
    targetId: thread._id.toString(),
    metadata: { threadId: thread._id.toString(), count: messages.length },
    ip: meta.ip,
  });

  return {
    threadId: thread._id.toString(),
    isOpen: windowState.isOpen,
    hasMore,
    nextCursor: hasMore && messages.length > 0 ? messages[messages.length - 1].id : null,
    messages,
  };
};

export const sendMessage = async (actor, threadId, { text, clientMessageId }, meta = {}) => {
  const { thread, isDoctor } = await assertThreadParticipant(actor, threadId);

  const windowState = await getFollowupWindowState(thread.doctorUserId, thread.patientUserId);
  if (!windowState.isOpen) {
    throw new ApiError(
      403,
      'Follow-up chat window has closed. Book a new appointment to continue messaging.',
      'CHAT_CLOSED',
    );
  }

  const existing = await ChatMessage.findOne({
    threadId: thread._id,
    senderUserId: actor._id,
    clientMessageId,
  });

  const recipientUserId = isDoctor
    ? thread.patientUserId.toString()
    : thread.doctorUserId.toString();

  if (existing) {
    return {
      duplicate: true,
      message: serializeMessage(existing),
      threadId: thread._id.toString(),
      recipientUserId,
      recipientUnreadCount: isDoctor ? thread.unreadCountPatient : thread.unreadCountDoctor,
    };
  }

  const ciphertext = encryptText(text);
  let saved;
  try {
    saved = await ChatMessage.create({
      threadId: thread._id,
      senderUserId: actor._id,
      senderRole: actor.role,
      ciphertext,
      clientMessageId,
    });
  } catch (err) {
    if (err.code === 11000) {
      const dup = await ChatMessage.findOne({
        threadId: thread._id,
        senderUserId: actor._id,
        clientMessageId,
      });
      if (dup) {
        return {
          duplicate: true,
          message: serializeMessage(dup),
          threadId: thread._id.toString(),
          recipientUserId,
          recipientUnreadCount: isDoctor ? thread.unreadCountPatient : thread.unreadCountDoctor,
        };
      }
    }
    throw err;
  }

  const updateFields = {
    $set: {
      lastMessageAt: saved.createdAt,
      lastMessagePreviewLength: text.length,
      lastAppointmentAt: windowState.lastAppointmentAt,
      closedAt: null,
    },
    $inc: isDoctor ? { unreadCountPatient: 1 } : { unreadCountDoctor: 1 },
  };

  const updatedThread = await ChatThread.findByIdAndUpdate(thread._id, updateFields, { new: true });

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'CHAT_MESSAGE_SENT',
    targetType: 'ChatMessage',
    targetId: saved._id.toString(),
    metadata: {
      threadId: thread._id.toString(),
      senderUserId: actor._id.toString(),
      recipientUserId,
    },
    ip: meta.ip,
  });

  return {
    duplicate: false,
    message: serializeMessage(saved),
    threadId: thread._id.toString(),
    recipientUserId,
    recipientUnreadCount: isDoctor
      ? updatedThread.unreadCountPatient
      : updatedThread.unreadCountDoctor,
  };
};

export const markThreadRead = async (actor, threadId) => {
  const { thread, isDoctor } = await assertThreadParticipant(actor, threadId);
  const readAt = new Date();

  await ChatMessage.updateMany(
    {
      threadId: thread._id,
      senderUserId: { $ne: actor._id },
      readAt: null,
    },
    { $set: { readAt } },
  );

  await ChatThread.updateOne(
    { _id: thread._id },
    { $set: isDoctor ? { unreadCountDoctor: 0 } : { unreadCountPatient: 0 } },
  );

  return {
    threadId: thread._id.toString(),
    readAt: readAt.toISOString(),
    otherUserId: isDoctor ? thread.patientUserId.toString() : thread.doctorUserId.toString(),
  };
};

export const getSharedThreadPeerIds = async (userId) => {
  const threads = await ChatThread.find({
    $or: [{ doctorUserId: userId }, { patientUserId: userId }],
  })
    .select('doctorUserId patientUserId')
    .lean();

  const peers = new Set();
  const selfStr = String(userId);
  for (const t of threads) {
    const docId = t.doctorUserId.toString();
    const patId = t.patientUserId.toString();
    peers.add(docId === selfStr ? patId : docId);
  }
  return Array.from(peers);
};

export const notifyNewChatMessageIfOffline = async ({ threadId, recipientUserId }) => {
  try {
    const recipient = await User.findById(recipientUserId).select('email isActive').lean();
    if (!recipient || !recipient.isActive || !recipient.email) {
      return;
    }

    const bucket = Math.floor(Date.now() / (15 * 60 * 1000));
    await sendNotificationEmail({
      dedupKey: `chat:new:${threadId}:${recipientUserId}:${bucket}`,
      eventType: 'CHAT_NEW_MESSAGE',
      recipientUserId,
      to: recipient.email,
      subject: 'You have a new message on MediSync',
      text: 'You have a new message on MediSync. Sign in to your MediSync dashboard to view it.',
    });
  } catch {
    // Non-blocking
  }
};
