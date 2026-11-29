import mongoose from 'mongoose';
import { z } from 'zod';
import {
  isValidDateString,
  timeStringToMinutes,
} from '../../utils/time.js';

export const objectIdSchema = z
  .string()
  .refine((value) => mongoose.Types.ObjectId.isValid(value), {
    message: 'Invalid ID format',
  });

export const dateStringSchema = z
  .string()
  .trim()
  .refine((value) => isValidDateString(value), {
    message: 'Date must be a valid calendar date in YYYY-MM-DD format',
  });

export const timeStringSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must use 24-hour HH:mm format');

export const timeRangeSchema = z
  .object({
    start: timeStringSchema,
    end: timeStringSchema,
  })
  .refine((range) => timeStringToMinutes(range.start) < timeStringToMinutes(range.end), {
    message: 'End time must be later than start time',
    path: ['end'],
  });

export const weeklyDaySchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  ranges: z.array(timeRangeSchema).max(12),
});

export const updateAvailabilitySchema = {
  body: z
    .object({
      weekly: z.array(weeklyDaySchema).max(7),
    })
    .superRefine((value, ctx) => {
      const seen = new Set();
      for (const [index, day] of value.weekly.entries()) {
        if (seen.has(day.dayOfWeek)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['weekly', index, 'dayOfWeek'],
            message: 'Each day of the week may only appear once',
          });
        }
        seen.add(day.dayOfWeek);
      }
    }),
};

export const exceptionIdParamSchema = {
  params: z.object({
    exceptionId: objectIdSchema,
  }),
};

export const doctorIdParamSchema = {
  params: z.object({
    id: objectIdSchema,
  }),
};

const exceptionBodyShape = {
  date: dateStringSchema,
  fullDayLeave: z.boolean().optional(),
  customRanges: z.array(timeRangeSchema).max(12).optional(),
  unavailableRanges: z.array(timeRangeSchema).max(12).optional(),
  note: z.string().trim().max(500).optional(),
};

export const createExceptionSchema = {
  body: z
    .object(exceptionBodyShape)
    .superRefine((value, ctx) => {
      const fullDayLeave = value.fullDayLeave === true;
      const custom = value.customRanges || [];
      const unavailable = value.unavailableRanges || [];

      if (fullDayLeave && (custom.length > 0 || unavailable.length > 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'A full-day leave cannot include custom or unavailable ranges',
          path: ['fullDayLeave'],
        });
      }

      if (!fullDayLeave && custom.length === 0 && unavailable.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Provide customRanges or unavailableRanges when this is not a full-day leave',
          path: ['unavailableRanges'],
        });
      }
    }),
};

export const updateExceptionSchema = {
  params: exceptionIdParamSchema.params,
  body: z.object({
    fullDayLeave: z.boolean().optional(),
    customRanges: z.array(timeRangeSchema).max(12).optional(),
    unavailableRanges: z.array(timeRangeSchema).max(12).optional(),
    note: z.string().trim().max(500).optional(),
  }),
};

export const listExceptionsSchema = {
  query: z.object({
    from: dateStringSchema.optional(),
    to: dateStringSchema.optional(),
  }),
};

export const slotsQuerySchema = {
  query: z
    .object({
      date: dateStringSchema.optional(),
      from: dateStringSchema.optional(),
      to: dateStringSchema.optional(),
      days: z.coerce.number().int().min(1).max(31).optional(),
    })
    .refine((value) => !(value.date && (value.from || value.to)), {
      message: 'Use either date or from/to, not both',
      path: ['date'],
    })
    .refine((value) => !value.from || !value.to || value.to >= value.from, {
      message: 'to must not be earlier than from',
      path: ['to'],
    }),
};
