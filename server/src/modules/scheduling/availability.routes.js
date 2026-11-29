import { Router } from 'express';
import {
  authenticate,
  authorizeRoles,
  optionalAuthenticate,
} from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from '../users/user.model.js';
import * as availabilityController from './availability.controller.js';
import {
  createExceptionSchema,
  doctorIdParamSchema,
  listExceptionsSchema,
  slotsQuerySchema,
  updateAvailabilitySchema,
  updateExceptionSchema,
} from './scheduling.validation.js';

const router = Router();

// Doctor self-service routes must come before the parametric /:id routes.
router.get(
  '/me/availability',
  authenticate,
  authorizeRoles(ROLES.DOCTOR),
  availabilityController.getMyAvailability,
);
router.put(
  '/me/availability',
  authenticate,
  authorizeRoles(ROLES.DOCTOR),
  validate(updateAvailabilitySchema),
  availabilityController.updateMyAvailability,
);

router.get(
  '/me/exceptions',
  authenticate,
  authorizeRoles(ROLES.DOCTOR),
  validate(listExceptionsSchema),
  availabilityController.listExceptions,
);
router.post(
  '/me/exceptions',
  authenticate,
  authorizeRoles(ROLES.DOCTOR),
  validate(createExceptionSchema),
  availabilityController.createException,
);
router.patch(
  '/me/exceptions/:exceptionId',
  authenticate,
  authorizeRoles(ROLES.DOCTOR),
  validate(updateExceptionSchema),
  availabilityController.updateException,
);
router.delete(
  '/me/exceptions/:exceptionId',
  authenticate,
  authorizeRoles(ROLES.DOCTOR),
  validate({ params: updateExceptionSchema.params }),
  availabilityController.deleteException,
);

router.get(
  '/:id/availability',
  optionalAuthenticate,
  validate(doctorIdParamSchema),
  availabilityController.getDoctorAvailability,
);
router.get(
  '/:id/slots',
  optionalAuthenticate,
  validate({ ...doctorIdParamSchema, ...slotsQuerySchema }),
  availabilityController.getDoctorSlots,
);

export default router;
