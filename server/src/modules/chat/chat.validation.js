import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../../config/env.js';

const objectIdSchema = z
  .string()
  .trim()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), {
    message: 'Invalid ID format',
  });

export const sanitizeChatText = (raw) =>
  String(raw ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();

export const createThreadSchema = {
  body: z
    .object({
      doctorUserId: objectIdSchema.optional(),
      patientUserId: objectIdSchema.optional(),
    })
    .refine((data) => Boolean(data.doctorUserId || data.patientUserId), {
      message: 'doctorUserId or patientUserId is required',
    }),
};

export const listThreadsSchema = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

export const threadIdParamSchema = {
  params: z.object({
    threadId: objectIdSchema,
  }),
};

export const listMessagesSchema = {
  params: threadIdParamSchema.params,
  query: z.object({
    before: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }),
};

export const messageTextSchema = z
  .string()
  .transform(sanitizeChatText)
  .refine((val) => val.length >= 1, {
    message: 'Message cannot be empty',
  })
  .refine((val) => val.length <= env.chatMaxMessageLength, {
    message: `Message cannot exceed ${env.chatMaxMessageLength} characters`,
  });

export const sendMessageSchema = {
  params: threadIdParamSchema.params,
  body: z.object({
    text: messageTextSchema,
    clientMessageId: z.string().trim().min(1, 'clientMessageId is required').max(120),
  }),
};
