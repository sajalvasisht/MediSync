import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Rate limiter protecting authentication endpoints from credential stuffing and brute-force attacks.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication requests. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED',
  },
});

export const chatSendRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.isTest ? 500 : 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many messages sent. Please wait a moment before sending again.',
    code: 'RATE_LIMIT_EXCEEDED',
  },
});
