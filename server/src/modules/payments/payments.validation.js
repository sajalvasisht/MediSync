import { z } from 'zod';

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format');

export const createOrderSchema = {
  body: z.object({
    appointmentId: objectIdSchema,
  }),
};

export const verifyPaymentSchema = {
  body: z.object({
    appointmentId: objectIdSchema,
    razorpayOrderId: z.string().trim().min(1, 'razorpayOrderId is required'),
    razorpayPaymentId: z.string().trim().min(1, 'razorpayPaymentId is required'),
    razorpaySignature: z.string().trim().min(1, 'razorpaySignature is required'),
  }),
};

export const listPaymentsSchema = {
  query: z.object({
    status: z.enum(['CREATED', 'CAPTURED', 'FAILED', 'REFUNDED']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

export const refundPaymentSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
  body: z
    .object({
      reason: z.string().trim().max(500).optional(),
    })
    .optional()
    .default({}),
};
