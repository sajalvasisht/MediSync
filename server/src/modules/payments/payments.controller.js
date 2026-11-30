import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as paymentService from './payment.service.js';

export const createOrder = asyncHandler(async (req, res) => {
  const result = await paymentService.createPaymentOrder(req.user, req.body, { ip: req.ip });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Payment order created successfully',
    data: result,
  });
});

export const verifyPayment = asyncHandler(async (req, res) => {
  const result = await paymentService.verifyPayment(req.user, req.body, { ip: req.ip });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payment verified and appointment confirmed',
    data: result,
  });
});

export const webhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const result = await paymentService.handleRazorpayWebhook(req.body, signature);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Webhook processed',
    data: result,
  });
});

export const listMyPayments = asyncHandler(async (req, res) => {
  const result = await paymentService.listMyPayments(req.user, req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payments retrieved successfully',
    data: result,
  });
});

export const refundPayment = asyncHandler(async (req, res) => {
  const payment = await paymentService.refundPayment(req.user, req.params.id, req.body, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payment refunded successfully',
    data: { payment },
  });
});
