import { ApiError } from '../../utils/ApiError.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import RefreshToken from '../auth/refreshToken.model.js';
import DoctorProfile from './doctorProfile.model.js';
import PatientProfile from './patientProfile.model.js';
import User, { ROLES } from './user.model.js';

const PATIENT_EDITABLE_FIELDS = [
  'phone',
  'dateOfBirth',
  'gender',
  'bloodGroup',
  'city',
  'timezone',
  'allergies',
  'emergencyContact',
];

const DOCTOR_EDITABLE_FIELDS = [
  'specialty',
  'city',
  'language',
  'fee',
  'bio',
  'yearsExp',
  'education',
  'hospital',
  'avatar',
  'consultType',
  'licenseNumber',
  'isAvailable',
  'timezone',
  'consultationDurationMinutes',
  'bufferMinutes',
];

const pickAllowedFields = (source, allowedKeys) => {
  const result = {};
  for (const key of allowedKeys) {
    if (source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result;
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const getUserWithProfileById = async (userId) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }

  let profile = null;
  if (user.role === ROLES.PATIENT) {
    profile = await PatientProfile.findOne({ userId: user._id });
  } else if (user.role === ROLES.DOCTOR) {
    profile = await DoctorProfile.findOne({ userId: user._id });
  }

  return { user: user.toJSON(), profile };
};

export const updateMyProfile = async (userId, role, payload) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }

  if (payload.name !== undefined) {
    user.name = payload.name;
    await user.save();
  }

  let profile = null;
  if (role === ROLES.PATIENT) {
    const updates = pickAllowedFields(payload, PATIENT_EDITABLE_FIELDS);
    profile = await PatientProfile.findOneAndUpdate(
      { userId: user._id },
      { $set: updates },
      { new: true, upsert: true, runValidators: true },
    );
  } else if (role === ROLES.DOCTOR) {
    const updates = pickAllowedFields(payload, DOCTOR_EDITABLE_FIELDS);
    profile = await DoctorProfile.findOneAndUpdate(
      { userId: user._id },
      { $set: updates },
      { new: true, runValidators: true },
    );
    if (!profile) {
      throw new ApiError(404, 'Doctor profile not found', 'PROFILE_NOT_FOUND');
    }
  }

  return { user: user.toJSON(), profile };
};

export const listUsers = async ({ role, isActive, search, page, limit }) => {
  const filter = {};
  if (role) filter.role = role;
  if (isActive !== undefined) filter.isActive = isActive;
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  return {
    users: users.map((u) => u.toJSON()),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const updateUserStatus = async (targetUserId, isActive, actor, meta = {}) => {
  if (targetUserId === actor.id && !isActive) {
    throw new ApiError(400, 'Administrators cannot deactivate their own account', 'SELF_DEACTIVATION_BLOCKED');
  }

  const user = await User.findByIdAndUpdate(
    targetUserId,
    { $set: { isActive } },
    { new: true, runValidators: true },
  );

  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }

  if (!isActive) {
    await RefreshToken.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'ACCOUNT_DEACTIVATED' } },
    );
  }

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'USER_STATUS_UPDATED',
    targetType: 'User',
    targetId: user._id,
    metadata: { isActive },
    ip: meta.ip,
  });

  return { user: user.toJSON() };
};

export const verifyDoctorProfile = async (doctorProfileId, { verificationStatus, verificationNote }, actor, meta = {}) => {
  const doctorProfile = await DoctorProfile.findById(doctorProfileId);
  if (!doctorProfile) {
    throw new ApiError(404, 'Doctor profile not found', 'DOCTOR_NOT_FOUND');
  }

  doctorProfile.verificationStatus = verificationStatus;
  doctorProfile.verifiedBy = actor._id;
  doctorProfile.verifiedAt = new Date();
  if (verificationNote !== undefined) {
    doctorProfile.verificationNote = verificationNote;
  }

  await doctorProfile.save();

  await recordAuditEvent({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'DOCTOR_VERIFICATION_UPDATED',
    targetType: 'DoctorProfile',
    targetId: doctorProfile._id,
    metadata: { verificationStatus },
    ip: meta.ip,
  });

  return { doctorProfile };
};
