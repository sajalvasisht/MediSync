import { Router } from 'express';
import { authenticate, authorizeRoles } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ROLES } from '../users/user.model.js';
import * as paymentsController from './payments.controller.js';
import {
  createOrderSchema,
  listPaymentsSchema,
  refundPaymentSchema,
  verifyPaymentSchema,
} from './payments.validation.js';

const router = Router();

// Razorpay server-to-server webhook (verified by HMAC signature)
router.post('/webhook', paymentsController.webhook);

router.use(authenticate);

router.post(
  '/create-order',
  authorizeRoles(ROLES.PATIENT),
  validate(createOrderSchema),
  paymentsController.createOrder,
);
router.post(
  '/verify',
  authorizeRoles(ROLES.PATIENT, ROLES.ADMIN),
  validate(verifyPaymentSchema),
  paymentsController.verifyPayment,
);
router.get('/me', validate(listPaymentsSchema), paymentsController.listMyPayments);
router.post(
  '/:id/refund',
  validate(refundPaymentSchema),
  paymentsController.refundPayment,
);

export default router;
