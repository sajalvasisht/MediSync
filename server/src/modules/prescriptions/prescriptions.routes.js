import { Router } from 'express';
import { authenticate, authorizeRoles } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from '../users/user.model.js';
import * as prescriptionsController from './prescriptions.controller.js';
import {
  createPrescriptionSchema,
  listPrescriptionsSchema,
  prescriptionIdParamSchema,
  verifyCodeParamSchema,
} from './prescriptions.validation.js';

const router = Router();

// Public verification endpoint returns non-PHI authenticity metadata only
router.get(
  '/verify/:code',
  validate(verifyCodeParamSchema),
  prescriptionsController.verifyPrescription,
);

router.use(authenticate);

router.post(
  '/',
  authorizeRoles(ROLES.DOCTOR),
  validate(createPrescriptionSchema),
  prescriptionsController.createPrescription,
);
router.get('/me', validate(listPrescriptionsSchema), prescriptionsController.listMyPrescriptions);
router.get(
  '/:id',
  validate(prescriptionIdParamSchema),
  prescriptionsController.getPrescription,
);
router.get(
  '/:id/pdf',
  validate(prescriptionIdParamSchema),
  prescriptionsController.downloadPrescriptionPdf,
);

export default router;
