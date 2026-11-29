import { z } from 'zod';
import {
  dateStringSchema,
  objectIdSchema,
  timeStringSchema,
} from '../scheduling/scheduling.validation.js';
import { APPOINTMENT_STATUS_VALUES } from './appointment.model.js';

export const createAppointmentSchema = {
  body: z.object({
    doctorId: objectIdSchema,
    date: dateStringSchema,
    start: timeStringSchema,
    notes: z.string().trim().max(1000).optional(),
  }),
};

export const appointmentIdParamSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
};

export const listAppointmentsSchema = {
  query: z
    .object({
      status: z.enum(APPOINTMENT_STATUS_VALUES).optional(),
      from: dateStringSchema.optional(),
      to: dateStringSchema.optional(),
      doctorId: objectIdSchema.optional(),
      patientId: objectIdSchema.optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    })
    .refine((value) => !value.from || !value.to || value.to >= value.from, {
      message: 'to must not be earlier than from',
      path: ['to'],
    }),
};

export const cancelAppointmentSchema = {
  params: appointmentIdParamSchema.params,
  body: z.object({
    reason: z.string().trim().max(500).optional(),
  }),
};

export const rescheduleAppointmentSchema = {
  params: appointmentIdParamSchema.params,
  body: z.object({
    date: dateStringSchema,
    start: timeStringSchema,
  }),
};

export const updateAppointmentStatusSchema = {
  params: appointmentIdParamSchema.params,
  body: z.object({
    status: z.enum(['COMPLETED', 'NO_SHOW']),
  }),
};
