import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as authService from './auth.service.js';

const getRequestMeta = (req) => ({
  ip: req.ip || '',
  userAgent: req.get('user-agent') || '',
});

export const register = asyncHandler(async (req, res) => {
  const result = await authService.registerUser(req.body, getRequestMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Account registered successfully',
    data: result,
  });
});

export const login = asyncHandler(async (req, res) => {
  const result = await authService.loginUser(req.body, getRequestMeta(req));
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Signed in successfully',
    data: result,
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refreshSession(req.body.refreshToken, getRequestMeta(req));
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Session refreshed successfully',
    data: result,
  });
});

export const logout = asyncHandler(async (req, res) => {
  const result = await authService.logoutSession(req.body.refreshToken, req.user || null, getRequestMeta(req));
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Signed out successfully',
    data: result,
  });
});

export const logoutAll = asyncHandler(async (req, res) => {
  const result = await authService.logoutAllSessions(req.user._id, req.user.role, getRequestMeta(req));
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Signed out from all active sessions',
    data: result,
  });
});

export const getMe = asyncHandler(async (req, res) => {
  const result = await authService.getCurrentUserWithProfile(req.user._id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Authenticated user retrieved',
    data: result,
  });
});

export const changePassword = asyncHandler(async (req, res) => {
  await authService.changeUserPassword(req.user._id, req.body, getRequestMeta(req));
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Password updated successfully. Please sign in again.',
    data: {},
  });
});
