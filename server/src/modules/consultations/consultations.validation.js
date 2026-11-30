import { z } from 'zod';

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format');

export const appointmentParamSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
};

export const endConsultationSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
  body: z
    .object({
      clinicalSummary: z.string().trim().max(4000).optional(),
    })
    .optional()
    .default({}),
};
