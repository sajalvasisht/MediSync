import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import {
  createSignedDownloadToken,
  decryptText,
  encryptText,
  verifySignedDownloadToken,
} from '../../utils/encryption.js';
import Appointment, { APPOINTMENT_STATUS } from '../appointments/appointment.model.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import PatientProfile from '../users/patientProfile.model.js';
import { ROLES } from '../users/user.model.js';
import MedicalRecord from './medicalRecord.model.js';
import { readEncryptedFile, saveEncryptedFile } from './storage.service.js';

const serializeRecord = (record, viewerUserId) => {
  const obj = {
    id: record._id.toString(),
    patientId: record.patientId.toString(),
    uploadedBy: record.uploadedBy.toString(),
    appointmentId: record.appointmentId ? record.appointmentId.toString() : null,
    recordType: record.recordType,
    title: record.title,
    description: record.description ? decryptText(record.description) : '',
    recordedAt: record.recordedAt,
    allergies: record.allergies || [],
    file: record.file
      ? {
          originalName: record.file.originalName,
          mimeType: record.file.mimeType,
          sizeBytes: record.file.sizeBytes,
          downloadUrl: viewerUserId
            ? `/api/records/${record._id.toString()}/download?token=${createSignedDownloadToken({
                recordId: record._id,
                userId: viewerUserId,
              })}`
            : null,
        }
      : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  return obj;
};

/**
 * Verify that a doctor has a legitimate treating relationship (CONFIRMED or COMPLETED appointment)
 * with the target patient before granting access to medical records.
 */
export const assertCanAccessPatientRecords = async (actor, patientId) => {
  if (!mongoose.Types.ObjectId.isValid(patientId)) {
    throw new ApiError(400, 'Invalid patient ID format', 'INVALID_IDENTIFIER');
  }

  if (actor.role === ROLES.ADMIN) {
    return;
  }

  if (actor.role === ROLES.PATIENT) {
    if (actor._id.toString() === String(patientId)) {
      return;
    }
    throw new ApiError(403, 'Patients can only access their own medical records', 'FORBIDDEN');
  }

  if (actor.role === ROLES.DOCTOR) {
    const hasRelationship = await Appointment.exists({
      doctorUserId: actor._id,
      patientId,
      status: { $in: [APPOINTMENT_STATUS.CONFIRMED, APPOINTMENT_STATUS.COMPLETED] },
    });
    if (!hasRelationship) {
      throw new ApiError(
        403,
        'Access denied: no confirmed or completed consultation relationship with this patient',
        'FORBIDDEN',
      );
    }
    return;
  }

  throw new ApiError(403, 'Access denied for medical records', 'FORBIDDEN');
};

export const createMedicalRecord = async (actor, payload, file = null, meta = {}) => {
  let targetPatientId = actor._id;

  if (actor.role === ROLES.DOCTOR || actor.role === ROLES.ADMIN) {
    if (!payload.patientId) {
      throw new ApiError(
        400,
        'patientId is required when a doctor or admin uploads a record',
        'PATIENT_ID_REQUIRED',
      );
    }
    await assertCanAccessPatientRecords(actor, payload.patientId);
    targetPatientId = new mongoose.Types.ObjectId(payload.patientId);
  } else if (payload.patientId && payload.patientId !== actor._id.toString()) {
    throw new ApiError(403, 'Patients can only upload their own medical records', 'FORBIDDEN');
  }

  if (!file && !payload.description && (!payload.allergies || payload.allergies.length === 0)) {
    throw new ApiError(
      400,
      'Provide a medical document file, description, or allergies list',
      'EMPTY_RECORD',
    );
  }

  let fileMeta = null;
  if (file) {
    const { storageKey } = await saveEncryptedFile({
      patientId: targetPatientId,
      buffer: file.buffer,
    });
    fileMeta = {
      storageKey,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      encrypted: true,
    };
  }

  const record = await MedicalRecord.create({
    patientId: targetPatientId,
    uploadedBy: actor._id,
    appointmentId: payload.appointmentId || null,
    recordType: payload.recordType,
    title: payload.title,
    description: payload.description ? encryptText(payload.description) : '',
    recordedAt: payload.recordedAt ? new Date(payload.recordedAt) : new Date(),
    allergies: payload.allergies || [],
    file: fileMeta,
  });

  if (payload.allergies && payload.allergies.length > 0) {
    await PatientProfile.findOneAndUpdate(
      { userId: targetPatientId },
      { $addToSet: { allergies: { $each: payload.allergies } } },
    );
  }

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'MEDICAL_RECORD_CREATED',
    targetType: 'MedicalRecord',
    targetId: record._id,
    metadata: {
      patientId: targetPatientId.toString(),
      recordType: record.recordType,
      hasFile: Boolean(fileMeta),
    },
    ip: meta.ip,
  });

  return serializeRecord(record, actor._id);
};

export const listPatientRecords = async (actor, patientId, query = {}, meta = {}) => {
  await assertCanAccessPatientRecords(actor, patientId);

  const filter = {
    patientId,
    isDeleted: false,
  };
  if (query.recordType) {
    filter.recordType = query.recordType;
  }
  if (query.from || query.to) {
    filter.recordedAt = {};
    if (query.from) filter.recordedAt.$gte = new Date(query.from);
    if (query.to) filter.recordedAt.$lte = new Date(query.to);
  }

  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;

  const [records, total, patientProfile] = await Promise.all([
    MedicalRecord.find(filter).sort({ recordedAt: -1, createdAt: -1 }).skip(skip).limit(limit),
    MedicalRecord.countDocuments(filter),
    PatientProfile.findOne({ userId: patientId }).select('allergies bloodGroup').lean(),
  ]);

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'MEDICAL_RECORDS_ACCESSED',
    targetType: 'Patient',
    targetId: patientId,
    metadata: { count: records.length },
    ip: meta.ip,
  });

  return {
    records: records.map((r) => serializeRecord(r, actor._id)),
    allergies: patientProfile?.allergies || [],
    bloodGroup: patientProfile?.bloodGroup || 'UNKNOWN',
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const getMedicalRecordById = async (actor, recordId, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(recordId)) {
    throw new ApiError(400, 'Invalid record ID format', 'INVALID_IDENTIFIER');
  }

  const record = await MedicalRecord.findOne({ _id: recordId, isDeleted: false });
  if (!record) {
    throw new ApiError(404, 'Medical record not found', 'RECORD_NOT_FOUND');
  }

  await assertCanAccessPatientRecords(actor, record.patientId);

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'MEDICAL_RECORD_ACCESSED',
    targetType: 'MedicalRecord',
    targetId: record._id,
    metadata: { patientId: record.patientId.toString(), recordType: record.recordType },
    ip: meta.ip,
  });

  return serializeRecord(record, actor._id);
};

export const downloadMedicalRecordFile = async ({ actor = null, token = null, recordId, ip = '' }) => {
  if (!mongoose.Types.ObjectId.isValid(recordId)) {
    throw new ApiError(400, 'Invalid record ID format', 'INVALID_IDENTIFIER');
  }

  const record = await MedicalRecord.findOne({ _id: recordId, isDeleted: false });
  if (!record || !record.file) {
    throw new ApiError(404, 'Medical document not found', 'FILE_NOT_FOUND');
  }

  let actorId = actor?._id;
  let actorRole = actor?.role || 'SIGNED_URL';

  if (actor) {
    await assertCanAccessPatientRecords(actor, record.patientId);
  } else if (token) {
    const decoded = verifySignedDownloadToken(token);
    if (!decoded || decoded.recordId !== recordId) {
      throw new ApiError(401, 'Invalid or expired download token', 'INVALID_DOWNLOAD_TOKEN');
    }
    actorId = decoded.userId;
  } else {
    throw new ApiError(401, 'Authentication or valid download token is required', 'AUTH_REQUIRED');
  }

  const buffer = await readEncryptedFile(record.file.storageKey);

  await recordAuditEvent({
    actorId,
    actorRole,
    action: 'MEDICAL_RECORD_DOWNLOADED',
    targetType: 'MedicalRecord',
    targetId: record._id,
    metadata: { patientId: record.patientId.toString() },
    ip,
  });

  return {
    buffer,
    mimeType: record.file.mimeType,
    originalName: record.file.originalName,
  };
};

export const deleteMedicalRecord = async (actor, recordId, meta = {}) => {
  if (!mongoose.Types.ObjectId.isValid(recordId)) {
    throw new ApiError(400, 'Invalid record ID format', 'INVALID_IDENTIFIER');
  }

  const record = await MedicalRecord.findOne({ _id: recordId, isDeleted: false });
  if (!record) {
    throw new ApiError(404, 'Medical record not found', 'RECORD_NOT_FOUND');
  }

  if (actor.role !== ROLES.ADMIN && !record.patientId.equals(actor._id)) {
    throw new ApiError(403, 'Only the patient owner or an admin can delete this record', 'FORBIDDEN');
  }

  record.isDeleted = true;
  record.deletedAt = new Date();
  await record.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'MEDICAL_RECORD_DELETED',
    targetType: 'MedicalRecord',
    targetId: record._id,
    metadata: { patientId: record.patientId.toString() },
    ip: meta.ip,
  });

  return { id: record._id.toString(), deleted: true };
};
