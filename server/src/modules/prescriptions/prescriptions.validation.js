import { z } from 'zod';

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format');

const medicationSchema = z.object({
  name: z.string().trim().min(1, 'Medication name is required').max(150),
  dosage: z.string().trim().min(1, 'Dosage is required').max(100),
  frequency: z.string().trim().min(1, 'Frequency is required').max(100),
  duration: z.string().trim().min(1, 'Duration is required').max(100),
  instructions: z.string().trim().max(300).optional().default(''),
});

export const createPrescriptionSchema = {
  body: z.object({
    appointmentId: objectIdSchema,
    diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(2000),
    medications: z.array(medicationSchema).min(1, 'At least one medication is required').max(30),
    advice: z.string().trim().max(3000).optional().default(''),
    followUpDate: z.string().datetime({ offset: true }).optional().nullable(),
  }),
};

export const prescriptionIdParamSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
};

export const verifyCodeParamSchema = {
  params: z.object({
    code: z.string().trim().min(4).max(64),
  }),
};

export const listPrescriptionsSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};
