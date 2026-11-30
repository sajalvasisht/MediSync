import multer from 'multer';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export const ALLOWED_MEDICAL_MIME_TYPES = Object.freeze([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const hasPrefix = (buf, bytes) => {
  if (buf.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[i] !== bytes[i]) return false;
  }
  return true;
};

/**
 * Verify actual file magic bytes match the declared MIME type.
 */
export const validateFileSignature = (buffer, mimetype) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return false;
  }

  switch (mimetype) {
    case 'application/pdf':
      return hasPrefix(buffer, [0x25, 0x50, 0x44, 0x46]); // %PDF
    case 'image/jpeg':
      return hasPrefix(buffer, [0xff, 0xd8, 0xff]);
    case 'image/png':
      return hasPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return (
        hasPrefix(buffer, [0x52, 0x49, 0x46, 0x46]) &&
        buffer.length >= 12 &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxUploadBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MEDICAL_MIME_TYPES.includes(file.mimetype)) {
      return cb(
        new ApiError(
          400,
          'Unsupported file type. Allowed types: PDF, JPEG, PNG, WEBP',
          'INVALID_FILE_TYPE',
        ),
      );
    }
    return cb(null, true);
  },
});

export const uploadMedicalDocument = (fieldName = 'file') => {
  const middleware = upload.single(fieldName);
  return (req, res, next) => {
    middleware(req, res, (err) => {
      if (!err) {
        if (req.file && !validateFileSignature(req.file.buffer, req.file.mimetype)) {
          return next(
            new ApiError(
              400,
              'File content does not match its declared type',
              'INVALID_FILE_CONTENT',
            ),
          );
        }
        return next();
      }
      if (err instanceof ApiError) {
        return next(err);
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(
            new ApiError(
              400,
              `File size exceeds maximum allowed limit of ${Math.round(env.maxUploadBytes / (1024 * 1024))}MB`,
              'FILE_TOO_LARGE',
            ),
          );
        }
        return next(new ApiError(400, err.message, 'UPLOAD_ERROR'));
      }
      return next(err);
    });
  };
};
