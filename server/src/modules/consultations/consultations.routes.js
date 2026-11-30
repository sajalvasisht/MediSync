import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import * as consultationsController from './consultations.controller.js';
import {
  appointmentParamSchema,
  endConsultationSchema,
} from './consultations.validation.js';

const router = Router();

router.use(authenticate);

router.post('/:id/token', validate(appointmentParamSchema), consultationsController.issueToken);
router.post('/:id/join', validate(appointmentParamSchema), consultationsController.join);
router.post('/:id/end', validate(endConsultationSchema), consultationsController.end);
router.get('/:id', validate(appointmentParamSchema), consultationsController.getOne);

export default router;
