import { Router } from 'express';
import {
  authenticate,
  authorizeRoles,
  optionalAuthenticate,
} from '../../middleware/auth.middleware.js';
import { uploadMedicalDocument } from '../../middleware/upload.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from '../users/user.model.js';
import * as recordsController from './records.controller.js';
import {
  listMyRecordsSchema,
  patientRecordsParamSchema,
  recordIdParamSchema,
  uploadRecordSchema,
} from './records.validation.js';

const router = Router();

// Download supports either Bearer auth or a short-lived signed ?token=...
router.get(
  '/:id/download',
  optionalAuthenticate,
  validate(recordIdParamSchema),
  recordsController.downloadRecord,
);

router.use(authenticate);

router.get(
  '/me',
  authorizeRoles(ROLES.PATIENT),
  validate(listMyRecordsSchema),
  recordsController.listMyRecords,
);
router.get(
  '/patient/:patientId',
  authorizeRoles(ROLES.DOCTOR, ROLES.ADMIN),
  validate(patientRecordsParamSchema),
  recordsController.listPatientRecords,
);
router.post(
  '/upload',
  uploadMedicalDocument('file'),
  validate(uploadRecordSchema),
  recordsController.uploadRecord,
);
router.get('/:id', validate(recordIdParamSchema), recordsController.getRecord);
router.delete('/:id', validate(recordIdParamSchema), recordsController.deleteRecord);

export default router;
