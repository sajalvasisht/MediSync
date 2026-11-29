import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';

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
  bcryptSaltRounds: Math.max(10, Number(process.env.BCRYPT_SALT_ROUNDS) || 12),
  bookingHoldMinutes: Math.max(1, Number(process.env.BOOKING_HOLD_MINUTES) || 10),
};
