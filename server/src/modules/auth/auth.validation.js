import { z } from 'zod';
import { CONSULT_TYPES } from '../users/doctorProfile.model.js';
import { ROLES } from '../users/user.model.js';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

const doctorProfileInputSchema = z.object({
  specialty: z.string().trim().min(2, 'Specialty is required').max(100),
  city: z.string().trim().max(100).optional(),
  language: z.array(z.string().trim().min(1)).min(1).optional(),
  fee: z.number().min(0).max(100000).optional(),
  bio: z.string().trim().max(2000).optional(),
  yearsExp: z.number().min(0).max(80).optional(),
  education: z.string().trim().max(500).optional(),
  hospital: z.string().trim().max(200).optional(),
  licenseNumber: z.string().trim().max(100).optional(),
  consultType: z.array(z.enum(CONSULT_TYPES)).min(1).optional(),
});

const patientProfileInputSchema = z.object({
  phone: z.string().trim().max(20).optional(),
  dateOfBirth: z.string().datetime().optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN']).optional(),
  city: z.string().trim().max(100).optional(),
  timezone: z.string().trim().max(64).optional(),
});

export const registerSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
      email: z.string().trim().email('Invalid email address').toLowerCase(),
      password: passwordSchema,
      role: z
        .enum([ROLES.PATIENT, ROLES.DOCTOR], {
          errorMap: () => ({ message: 'Public registration is restricted to PATIENT or DOCTOR roles' }),
        })
        .default(ROLES.PATIENT),
      doctorProfile: doctorProfileInputSchema.optional(),
      patientProfile: patientProfileInputSchema.optional(),
    })
    .superRefine((data, ctx) => {
      if (data.role === ROLES.DOCTOR && !data.doctorProfile?.specialty) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['doctorProfile', 'specialty'],
          message: 'doctorProfile.specialty is required when registering as a DOCTOR',
        });
      }
    }),
};

export const loginSchema = {
  body: z.object({
    email: z.string().trim().email('Invalid email address').toLowerCase(),
    password: z.string().min(1, 'Password is required'),
  }),
};

export const refreshTokenSchema = {
  body: z.object({
    refreshToken: z.string().min(1, 'Refresh token is required'),
  }),
};

export const logoutSchema = {
  body: z.object({
    refreshToken: z.string().min(1).optional(),
  }),
};

export const changePasswordSchema = {
  body: z
    .object({
      currentPassword: z.string().min(1, 'Current password is required'),
      newPassword: passwordSchema,
    })
    .refine((data) => data.currentPassword !== data.newPassword, {
      message: 'New password must be different from the current password',
      path: ['newPassword'],
    }),
};
