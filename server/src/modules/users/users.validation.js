import mongoose from 'mongoose';
import { z } from 'zod';
import { CONSULT_TYPES, VERIFICATION_STATUS } from './doctorProfile.model.js';
import { ROLE_VALUES } from './user.model.js';

const objectIdString = z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
  message: 'Invalid ID format',
});

export const userIdParamSchema = {
  params: z.object({
    id: objectIdString,
  }),
};

export const doctorProfileParamSchema = {
  params: z.object({
    doctorProfileId: objectIdString,
  }),
};

export const updateMyProfileSchema = {
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(20).optional(),
    dateOfBirth: z.string().datetime().nullable().optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).optional(),
    bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN']).optional(),
    city: z.string().trim().max(100).optional(),
    timezone: z.string().trim().max(64).optional(),
    allergies: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    emergencyContact: z
      .object({
        name: z.string().trim().max(100).optional(),
        relation: z.string().trim().max(50).optional(),
        phone: z.string().trim().max(20).optional(),
      })
      .optional(),
    // Doctor-editable profile fields
    specialty: z.string().trim().min(2).max(100).optional(),
    language: z.array(z.string().trim().min(1).max(50)).min(1).max(20).optional(),
    fee: z.number().min(0).max(100000).optional(),
    bio: z.string().trim().max(2000).optional(),
    yearsExp: z.number().min(0).max(80).optional(),
    education: z.string().trim().max(500).optional(),
    hospital: z.string().trim().max(200).optional(),
    avatar: z.string().trim().max(500).optional(),
    consultType: z.array(z.enum(CONSULT_TYPES)).min(1).optional(),
    licenseNumber: z.string().trim().max(100).optional(),
    isAvailable: z.boolean().optional(),
    consultationDurationMinutes: z.number().int().min(5).max(120).optional(),
    bufferMinutes: z.number().int().min(0).max(60).optional(),
  }),
};

export const listUsersSchema = {
  query: z.object({
    role: z.enum(ROLE_VALUES).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
};

export const updateUserStatusSchema = {
  params: z.object({
    id: objectIdString,
  }),
  body: z.object({
    isActive: z.boolean(),
  }),
};

export const verifyDoctorSchema = {
  params: z.object({
    doctorProfileId: objectIdString,
  }),
  body: z.object({
    verificationStatus: z.enum([
      VERIFICATION_STATUS.VERIFIED,
      VERIFICATION_STATUS.REJECTED,
      VERIFICATION_STATUS.PENDING,
    ]),
    verificationNote: z.string().trim().max(500).optional(),
  }),
};
