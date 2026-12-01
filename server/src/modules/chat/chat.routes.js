import { Router } from 'express';
import { authenticate, authorizeRoles } from '../../middleware/auth.middleware.js';
import { chatSendRateLimiter } from '../../middleware/rateLimit.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from '../users/user.model.js';
import * as chatController from './chat.controller.js';
import {
  createThreadSchema,
  listMessagesSchema,
  listThreadsSchema,
  sendMessageSchema,
  threadIdParamSchema,
} from './chat.validation.js';

const router = Router();

router.use(authenticate);
router.use(authorizeRoles(ROLES.DOCTOR, ROLES.PATIENT));

router.post('/', validate(createThreadSchema), chatController.createOrGetThread);
router.get('/', validate(listThreadsSchema), chatController.listMyThreads);
router.get(
  '/:threadId/messages',
  validate(listMessagesSchema),
  chatController.getThreadMessages,
);
router.post(
  '/:threadId/messages',
  chatSendRateLimiter,
  validate(sendMessageSchema),
  chatController.sendMessage,
);
router.patch(
  '/:threadId/read',
  validate(threadIdParamSchema),
  chatController.markThreadRead,
);

export default router;
