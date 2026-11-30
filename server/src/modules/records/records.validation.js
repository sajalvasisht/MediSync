import { z } from 'zod';
import { RECORD_TYPE_VALUES } from './medicalRecord.model.js';

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format');

export const recordIdParamSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
};

export const patientRecordsParamSchema = {
  params: z.object({
    patientId: objectIdSchema,
  }),
  query: z.object({
    recordType: z.enum(RECORD_TYPE_VALUES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

export const listMyRecordsSchema = {
  query: z.object({
    recordType: z.enum(RECORD_TYPE_VALUES).optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

export const uploadRecordSchema = {
  body: z.object({
    recordType: z.enum(RECORD_TYPE_VALUES).default('LAB_REPORT'),
    title: z.string().trim().min(2, 'Title is required').max(200),
    description: z.string().trim().max(4000).optional().default(''),
    recordedAt: z.string().datetime({ offset: true }).optional(),
    appointmentId: objectIdSchema.optional(),
    patientId: objectIdSchema.optional(),
    allergies: z
      .union([
        z.array(z.string().trim().min(1).max(100)),
        z.string().transform((s) =>
          s
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      ])
      .optional(),
  }),
};
