import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as usersService from './users.service.js';

export const getMyProfile = asyncHandler(async (req, res) => {
  const result = await usersService.getUserWithProfileById(req.user._id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Profile retrieved successfully',
    data: result,
  });
});

export const updateMyProfile = asyncHandler(async (req, res) => {
  const result = await usersService.updateMyProfile(req.user._id, req.user.role, req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Profile updated successfully',
    data: result,
  });
});

export const listUsers = asyncHandler(async (req, res) => {
  const result = await usersService.listUsers(req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Users retrieved successfully',
    data: result,
  });
});

export const getUserById = asyncHandler(async (req, res) => {
  const result = await usersService.getUserWithProfileById(req.params.id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'User retrieved successfully',
    data: result,
  });
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const result = await usersService.updateUserStatus(
    req.params.id,
    req.body.isActive,
    req.user,
    { ip: req.ip || '' },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'User status updated successfully',
    data: result,
  });
});

export const verifyDoctor = asyncHandler(async (req, res) => {
  const result = await usersService.verifyDoctorProfile(
    req.params.doctorProfileId,
    req.body,
    req.user,
    { ip: req.ip || '' },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Doctor verification status updated',
    data: result,
  });
});
