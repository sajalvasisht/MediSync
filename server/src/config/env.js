import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';

if (!isTest) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const requiredInNonTest = ['MONGODB_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];

if (!isTest) {
  for (const key of requiredInNonTest) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest,
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/medisync_test',
  jwtSecret: process.env.JWT_SECRET || 'test-only-access-secret-minimum-32-characters',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'test-only-refresh-secret-minimum-32-characters',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  autoVerifyDoctors: process.env.AUTO_VERIFY_DOCTORS === 'true',
  bcryptSaltRounds: Math.max(10, Number(process.env.BCRYPT_SALT_ROUNDS) || 12),
  bookingHoldMinutes: Math.max(1, Number(process.env.BOOKING_HOLD_MINUTES) || 10),
  encryptionKey:
    process.env.ENCRYPTION_KEY ||
    (isTest
      ? 'test-only-encryption-key-minimum-32-chars!!'
      : 'dev-only-insecure-encryption-key-change-me'),
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT) || 587,
  smtpUser: process.env.SMTP_USER || '',
  smtpPassword: process.env.SMTP_PASSWORD || '',
  smtpFrom: process.env.SMTP_FROM || 'no-reply@medisync.health',
  stunUrls: process.env.STUN_URLS
    ? process.env.STUN_URLS.split(',').map((s) => s.trim()).filter(Boolean)
    : ['stun:stun.l.google.com:19302'],
  turnUrl: process.env.TURN_URL || '',
  turnUsername: process.env.TURN_USERNAME || '',
  turnCredential: process.env.TURN_CREDENTIAL || '',
  storageDir: process.env.STORAGE_DIR || path.resolve(__dirname, '../../storage/records'),
  maxUploadBytes: Math.max(1024, Number(process.env.MAX_UPLOAD_BYTES) || 5 * 1024 * 1024),
  signedUrlTtlSeconds: Math.max(30, Number(process.env.SIGNED_URL_TTL_SECONDS) || 300),
  chatFollowupDays: Math.max(1, Number(process.env.CHAT_FOLLOWUP_DAYS) || 14),
  chatMaxMessageLength: Math.max(100, Number(process.env.CHAT_MAX_MESSAGE_LENGTH) || 2000),
};
