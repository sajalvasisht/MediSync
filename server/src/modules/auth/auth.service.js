import bcrypt from 'bcrypt';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { hashToken, signAccessToken, signRefreshToken, verifyRefreshToken } from '../../utils/jwt.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import DoctorProfile, { VERIFICATION_STATUS } from '../users/doctorProfile.model.js';
import PatientProfile from '../users/patientProfile.model.js';
import User, { ROLES } from '../users/user.model.js';
import RefreshToken from './refreshToken.model.js';

const getProfileForUser = async (user) => {
  if (user.role === ROLES.DOCTOR) {
    return DoctorProfile.findOne({ userId: user._id });
  }
  if (user.role === ROLES.PATIENT) {
    return PatientProfile.findOne({ userId: user._id });
  }
  return null;
};

const issueSessionTokens = async (user, meta = {}) => {
  const payload = {
    sub: user._id.toString(),
    role: user.role,
  };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);
  const decodedRefresh = verifyRefreshToken(refreshToken);

  await RefreshToken.create({
    userId: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(decodedRefresh.exp * 1000),
    ip: meta.ip || '',
    userAgent: meta.userAgent || '',
  });

  return {
    accessToken,
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: env.jwtAccessExpiresIn,
  };
};

export const registerUser = async (input, meta = {}) => {
  const existing = await User.findOne({ email: input.email });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, env.bcryptSaltRounds);
  const user = await User.create({
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
  });

  let profile = null;
  try {
    if (user.role === ROLES.DOCTOR) {
      profile = await DoctorProfile.create({
        userId: user._id,
        ...input.doctorProfile,
        ...(env.autoVerifyDoctors
          ? {
              verificationStatus: VERIFICATION_STATUS.VERIFIED,
              verifiedAt: new Date(),
            }
          : {}),
      });
    } else {
      profile = await PatientProfile.create({
        userId: user._id,
        ...(input.patientProfile || {}),
      });
    }
  } catch (err) {
    // Clean up orphaned User document if profile creation fails on standalone MongoDB
    await User.deleteOne({ _id: user._id });
    throw err;
  }

  const tokens = await issueSessionTokens(user, meta);

  await recordAuditEvent({
    actorId: user._id,
    actorRole: user.role,
    action: 'AUTH_REGISTER',
    targetType: 'User',
    targetId: user._id,
    metadata: { role: user.role },
    ip: meta.ip,
  });

  return { user: user.toJSON(), profile, tokens };
};

export const loginUser = async ({ email, password }, meta = {}) => {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    await recordAuditEvent({
      action: 'AUTH_LOGIN_FAILED',
      targetType: 'User',
      metadata: { reason: 'UNKNOWN_EMAIL' },
      ip: meta.ip,
    });
    throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    await recordAuditEvent({
      actorId: user._id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_FAILED',
      targetType: 'User',
      targetId: user._id,
      metadata: { reason: 'WRONG_PASSWORD' },
      ip: meta.ip,
    });
    throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    await recordAuditEvent({
      actorId: user._id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_BLOCKED',
      targetType: 'User',
      targetId: user._id,
      metadata: { reason: 'ACCOUNT_INACTIVE' },
      ip: meta.ip,
    });
    throw new ApiError(403, 'Your account has been deactivated. Contact support.', 'ACCOUNT_INACTIVE');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const [tokens, profile] = await Promise.all([
    issueSessionTokens(user, meta),
    getProfileForUser(user),
  ]);

  await recordAuditEvent({
    actorId: user._id,
    actorRole: user.role,
    action: 'AUTH_LOGIN_SUCCESS',
    targetType: 'User',
    targetId: user._id,
    ip: meta.ip,
  });

  return { user: user.toJSON(), profile, tokens };
};

export const refreshSession = async (refreshToken, meta = {}) => {
  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new ApiError(401, 'Refresh token has expired', 'REFRESH_TOKEN_EXPIRED');
    }
    throw new ApiError(401, 'Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  const tokenHash = hashToken(refreshToken);
  const storedToken = await RefreshToken.findOne({ tokenHash });
  if (!storedToken) {
    throw new ApiError(401, 'Refresh token is not recognized', 'INVALID_REFRESH_TOKEN');
  }

  // Detect reuse of a previously rotated or revoked refresh token and revoke the entire family
  if (storedToken.revokedAt) {
    await RefreshToken.updateMany(
      { userId: storedToken.userId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'TOKEN_REUSE_DETECTED' } },
    );

    await recordAuditEvent({
      actorId: storedToken.userId,
      action: 'AUTH_TOKEN_REUSE_DETECTED',
      targetType: 'RefreshToken',
      targetId: storedToken._id,
      ip: meta.ip,
    });

    throw new ApiError(401, 'Refresh token was already used or revoked', 'TOKEN_REUSE_DETECTED');
  }

  if (storedToken.expiresAt <= new Date()) {
    storedToken.revokedAt = new Date();
    storedToken.revokedReason = 'EXPIRED';
    await storedToken.save();
    throw new ApiError(401, 'Refresh token has expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const user = await User.findById(decoded.sub);
  if (!user) {
    throw new ApiError(401, 'User no longer exists', 'USER_NOT_FOUND');
  }
  if (!user.isActive) {
    throw new ApiError(403, 'Account has been deactivated', 'ACCOUNT_INACTIVE');
  }

  const newTokens = await issueSessionTokens(user, meta);
  storedToken.revokedAt = new Date();
  storedToken.revokedReason = 'ROTATED';
  storedToken.replacedByTokenHash = hashToken(newTokens.refreshToken);
  await storedToken.save();

  return { user: user.toJSON(), tokens: newTokens };
};

export const logoutSession = async (refreshToken, actorUser = null, meta = {}) => {
  if (!refreshToken) {
    return { revoked: false };
  }

  const tokenHash = hashToken(refreshToken);
  const storedToken = await RefreshToken.findOne({ tokenHash });
  if (!storedToken || storedToken.revokedAt) {
    return { revoked: false };
  }

  storedToken.revokedAt = new Date();
  storedToken.revokedReason = 'USER_LOGOUT';
  await storedToken.save();

  await recordAuditEvent({
    actorId: actorUser?._id || storedToken.userId,
    actorRole: actorUser?.role || null,
    action: 'AUTH_LOGOUT',
    targetType: 'RefreshToken',
    targetId: storedToken._id,
    ip: meta.ip,
  });

  return { revoked: true };
};

export const logoutAllSessions = async (userId, actorRole, meta = {}) => {
  const result = await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'USER_LOGOUT_ALL' } },
  );

  await recordAuditEvent({
    actorId: userId,
    actorRole,
    action: 'AUTH_LOGOUT_ALL',
    targetType: 'User',
    targetId: userId,
    metadata: { revokedCount: result.modifiedCount },
    ip: meta.ip,
  });

  return { revokedCount: result.modifiedCount };
};

export const getCurrentUserWithProfile = async (userId) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }

  const profile = await getProfileForUser(user);
  return { user: user.toJSON(), profile };
};

export const changeUserPassword = async (userId, { currentPassword, newPassword }, meta = {}) => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }

  const isCurrentValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isCurrentValid) {
    throw new ApiError(401, 'Current password is incorrect', 'INVALID_CREDENTIALS');
  }

  user.passwordHash = await bcrypt.hash(newPassword, env.bcryptSaltRounds);
  user.passwordChangedAt = new Date();
  await user.save();

  await RefreshToken.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'PASSWORD_CHANGED' } },
  );

  await recordAuditEvent({
    actorId: user._id,
    actorRole: user.role,
    action: 'AUTH_PASSWORD_CHANGED',
    targetType: 'User',
    targetId: user._id,
    ip: meta.ip,
  });
};
