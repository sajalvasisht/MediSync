import crypto from 'crypto';
import { env } from '../config/env.js';

const PREFIX = 'v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

const getKey = () => {
  return crypto.createHash('sha256').update(String(env.encryptionKey)).digest();
};

/**
 * Encrypt sensitive UTF-8 text using AES-256-GCM.
 * Returns empty string for null/undefined/empty values.
 */
export const encryptText = (plaintext) => {
  if (plaintext === null || plaintext === undefined || plaintext === '') {
    return '';
  }
  const str = String(plaintext);
  if (str.startsWith(PREFIX)) {
    return str;
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
};

/**
 * Decrypt AES-256-GCM encrypted text. Returns plaintext unchanged if unprefixed.
 */
export const decryptText = (payload) => {
  if (payload === null || payload === undefined || payload === '') {
    return '';
  }
  const str = String(payload);
  if (!str.startsWith(PREFIX)) {
    return str;
  }

  const parts = str.slice(PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
};

/**
 * Encrypt a binary buffer (e.g. medical document) for private storage at rest.
 * Layout: [12-byte IV][16-byte AuthTag][Ciphertext]
 */
export const encryptBuffer = (buffer) => {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
};

/**
 * Decrypt a binary buffer encrypted by encryptBuffer.
 */
export const decryptBuffer = (payload) => {
  if (!Buffer.isBuffer(payload) || payload.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid encrypted buffer');
  }
  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = payload.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
};

/**
 * Create a short-lived HMAC-signed token scoped to a specific record and user.
 */
export const createSignedDownloadToken = ({ recordId, userId, ttlSeconds = env.signedUrlTtlSeconds }) => {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(
    JSON.stringify({ recordId: String(recordId), userId: String(userId), exp }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', env.jwtSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
};

/**
 * Verify a short-lived download token and return its payload, or null if invalid/expired.
 */
export const verifySignedDownloadToken = (token) => {
  if (typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [body, sig] = token.split('.');
  if (!body || !sig) {
    return null;
  }
  const expectedSig = crypto.createHmac('sha256', env.jwtSecret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.recordId || !parsed.userId || !parsed.exp) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};
