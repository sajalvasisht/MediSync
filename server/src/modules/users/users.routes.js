import { Router } from 'express';
import {
  authenticate,
  authorizeOwnerOrRoles,
  authorizeRoles,
} from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from './user.model.js';
import * as usersController from './users.controller.js';
import {
  listUsersSchema,
  updateMyProfileSchema,
  updateUserStatusSchema,
  userIdParamSchema,
  verifyDoctorSchema,
} from './users.validation.js';

const router = Router();

router.use(authenticate);

router.get('/me/profile', usersController.getMyProfile);
router.patch('/me/profile', validate(updateMyProfileSchema), usersController.updateMyProfile);

router.get('/', authorizeRoles(ROLES.ADMIN), validate(listUsersSchema), usersController.listUsers);
router.get(
  '/:id',
  validate(userIdParamSchema),
  authorizeOwnerOrRoles('id', ROLES.ADMIN),
  usersController.getUserById,
);
router.patch(
  '/:id/status',
  authorizeRoles(ROLES.ADMIN),
  validate(updateUserStatusSchema),
  usersController.updateUserStatus,
);
router.patch(
  '/doctors/:doctorProfileId/verify',
  authorizeRoles(ROLES.ADMIN),
  validate(verifyDoctorSchema),
  usersController.verifyDoctor,
);

export default router;
