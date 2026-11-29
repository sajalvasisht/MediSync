import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

/**
 * Sign a short-lived JWT access token.
 */
export const signAccessToken = (payload) => {
  return jwt.sign({ ...payload, tokenType: 'access' }, env.jwtSecret, {
    expiresIn: env.jwtAccessExpiresIn,
  });
};

/**
 * Sign a refresh token carrying a unique token identifier (jti) to guarantee unique hashes.
 */
export const signRefreshToken = (payload) => {
  const jti = crypto.randomUUID();
  return jwt.sign({ ...payload, jti, tokenType: 'refresh' }, env.jwtRefreshSecret, {
    expiresIn: env.jwtRefreshExpiresIn,
  });
};

/**
 * Verify an access token and return its decoded payload.
 */
export const verifyAccessToken = (token) => {
  const decoded = jwt.verify(token, env.jwtSecret);
  if (decoded.tokenType !== 'access') {
    throw new jwt.JsonWebTokenError('Invalid token type');
  }
  return decoded;
};

/**
 * Verify a refresh token and return its decoded payload.
 */
export const verifyRefreshToken = (token) => {
  const decoded = jwt.verify(token, env.jwtRefreshSecret);
  if (decoded.tokenType !== 'refresh') {
    throw new jwt.JsonWebTokenError('Invalid token type');
  }
  return decoded;
};

/**
 * Hash a token with SHA-256 before persisting or querying it in the database.
 */
export const hashToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};
