import User from '../modules/users/user.model.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { verifyAccessToken } from '../utils/jwt.js';

const extractBearerToken = (req) => {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') {
    return null;
  }
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return null;
  }
  return token.trim();
};

const resolveUserFromToken = async (token) => {
  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new ApiError(401, 'Access token has expired', 'TOKEN_EXPIRED');
    }
    throw new ApiError(401, 'Invalid access token', 'INVALID_TOKEN');
  }

  const user = await User.findById(decoded.sub).select('name email role isActive isEmailVerified passwordChangedAt');
  if (!user) {
    throw new ApiError(401, 'Authentication failed: user no longer exists', 'USER_NOT_FOUND');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Account has been deactivated', 'ACCOUNT_INACTIVE');
  }

  if (user.passwordChangedAt && decoded.iat) {
    const changedAtSeconds = Math.floor(user.passwordChangedAt.getTime() / 1000);
    if (decoded.iat < changedAtSeconds) {
      throw new ApiError(401, 'Password was changed recently. Please sign in again.', 'TOKEN_REVOKED');
    }
  }

  return {
    id: user._id.toString(),
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    isEmailVerified: user.isEmailVerified,
  };
};

/**
 * Require a valid Bearer access token and attach the active user to req.user.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    throw new ApiError(401, 'Authentication token is required', 'AUTH_REQUIRED');
  }

  req.user = await resolveUserFromToken(token);
  next();
});

/**
 * Attach req.user when a valid Bearer token is supplied, otherwise continue anonymously.
 */
export const optionalAuthenticate = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (token) {
    req.user = await resolveUserFromToken(token);
  }
  next();
});

/**
 * Restrict route access to users matching one of the allowed roles.
 */
export const authorizeRoles = (...allowedRoles) => {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication is required', 'AUTH_REQUIRED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(new ApiError(403, 'You do not have permission to perform this action', 'FORBIDDEN'));
    }

    return next();
  };
};

/**
 * Allow access if the authenticated user owns the target resource ID or holds an allowed role (e.g. ADMIN).
 */
export const authorizeOwnerOrRoles = (getOwnerId, ...allowedRoles) => {
  return asyncHandler(async (req, _res, next) => {
    if (!req.user) {
      throw new ApiError(401, 'Authentication is required', 'AUTH_REQUIRED');
    }

    if (allowedRoles.includes(req.user.role)) {
      return next();
    }

    const ownerId = typeof getOwnerId === 'function' ? await getOwnerId(req) : req.params[getOwnerId];
    if (!ownerId || ownerId.toString() !== req.user.id) {
      throw new ApiError(403, 'Access denied for this resource', 'FORBIDDEN');
    }

    return next();
  });
};
