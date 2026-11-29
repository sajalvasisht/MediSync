import { Router } from 'express';
import { authenticate, authorizeRoles } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from '../users/user.model.js';
import * as appointmentsController from './appointments.controller.js';
import {
  appointmentIdParamSchema,
  cancelAppointmentSchema,
  createAppointmentSchema,
  listAppointmentsSchema,
  rescheduleAppointmentSchema,
  updateAppointmentStatusSchema,
} from './appointments.validation.js';

const router = Router();

router.use(authenticate);

router.post(
  '/',
  authorizeRoles(ROLES.PATIENT),
  validate(createAppointmentSchema),
  appointmentsController.createHold,
);
router.get('/', validate(listAppointmentsSchema), appointmentsController.listAppointments);
router.get(
  '/:id',
  validate(appointmentIdParamSchema),
  appointmentsController.getAppointment,
);
router.post(
  '/:id/confirm',
  validate(appointmentIdParamSchema),
  appointmentsController.confirmAppointment,
);
router.post(
  '/:id/cancel',
  validate(cancelAppointmentSchema),
  appointmentsController.cancelAppointment,
);
router.patch(
  '/:id/reschedule',
  validate(rescheduleAppointmentSchema),
  appointmentsController.rescheduleAppointment,
);
router.patch(
  '/:id/status',
  validate(updateAppointmentStatusSchema),
  appointmentsController.updateAppointmentStatus,
);

export default router;
