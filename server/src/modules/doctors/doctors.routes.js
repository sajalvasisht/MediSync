import { Router } from 'express';
import { optionalAuthenticate } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import * as doctorsController from './doctors.controller.js';
import { doctorIdParamSchema, listDoctorsSchema } from './doctors.validation.js';

const router = Router();

router.get('/', validate(listDoctorsSchema), doctorsController.listDoctors);
router.get('/:id', optionalAuthenticate, validate(doctorIdParamSchema), doctorsController.getDoctorById);

export default router;
