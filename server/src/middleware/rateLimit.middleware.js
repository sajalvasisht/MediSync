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
