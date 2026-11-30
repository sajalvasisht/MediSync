import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../../config/env.js';
import { decryptBuffer, encryptBuffer } from '../../utils/encryption.js';

/**
 * Private encrypted local storage for medical documents.
 * Files are never placed under a static web root and are encrypted at rest with AES-256-GCM.
 */
export const saveEncryptedFile = async ({ patientId, buffer }) => {
  const safePatientId = String(patientId).replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${crypto.randomUUID()}.enc`;
  const storageKey = path.join(safePatientId, fileName);
  const fullPath = path.resolve(env.storageDir, storageKey);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  const encrypted = encryptBuffer(buffer);
  await fs.writeFile(fullPath, encrypted);

  return { storageKey };
};

export const readEncryptedFile = async (storageKey) => {
  const resolvedBase = path.resolve(env.storageDir);
  const fullPath = path.resolve(resolvedBase, storageKey);

  // Prevent path traversal outside storageDir
  if (!fullPath.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Invalid storage key');
  }

  const encrypted = await fs.readFile(fullPath);
  return decryptBuffer(encrypted);
};

export const deleteEncryptedFile = async (storageKey) => {
  const resolvedBase = path.resolve(env.storageDir);
  const fullPath = path.resolve(resolvedBase, storageKey);
  if (!fullPath.startsWith(`${resolvedBase}${path.sep}`)) {
    return;
  }
  await fs.unlink(fullPath).catch(() => {});
};
