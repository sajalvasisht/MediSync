import mongoose from 'mongoose';
import { z } from 'zod';
import { CONSULT_TYPES } from '../users/doctorProfile.model.js';

export const listDoctorsSchema = {
  query: z.object({
    specialty: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    language: z.string().trim().max(50).optional(),
    maxFee: z.coerce.number().min(0).optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    available: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    consultType: z.enum(CONSULT_TYPES).optional(),
    search: z.string().trim().max(100).optional(),
    sort: z.enum(['rating_desc', 'fee_asc', 'fee_desc', 'exp_desc']).default('rating_desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  }),
};

export const doctorIdParamSchema = {
  params: z.object({
    id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
      message: 'Invalid doctor ID format',
    }),
  }),
};
