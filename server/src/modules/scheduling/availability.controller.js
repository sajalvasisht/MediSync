import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as availabilityService from './availability.service.js';
import * as exceptionsService from './exceptions.service.js';
import * as slotsService from './slots.service.js';

export const getMyAvailability = asyncHandler(async (req, res) => {
  const data = await availabilityService.getMyAvailability(req.user.id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Availability retrieved successfully',
    data,
  });
});

export const updateMyAvailability = asyncHandler(async (req, res) => {
  const data = await availabilityService.updateMyAvailability(
    req.user.id,
    req.body,
    req.user,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Availability updated successfully',
    data,
  });
});

export const getDoctorAvailability = asyncHandler(async (req, res) => {
  const data = await availabilityService.getAvailabilityForDoctor(
    req.params.id,
    req.user || null,
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Doctor availability retrieved successfully',
    data,
  });
});

export const getDoctorSlots = asyncHandler(async (req, res) => {
  const data = await slotsService.getAvailableSlots(
    req.params.id,
    req.query,
    req.user || null,
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Available slots retrieved successfully',
    data,
  });
});

export const listExceptions = asyncHandler(async (req, res) => {
  const data = await exceptionsService.listExceptions(req.user.id, req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Schedule exceptions retrieved successfully',
    data: { exceptions: data },
  });
});

export const createException = asyncHandler(async (req, res) => {
  const data = await exceptionsService.createException(
    req.user.id,
    req.body,
    req.user,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Schedule exception created successfully',
    data: { exception: data },
  });
});

export const updateException = asyncHandler(async (req, res) => {
  const data = await exceptionsService.updateException(
    req.user.id,
    req.params.exceptionId,
    req.body,
    req.user,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Schedule exception updated successfully',
    data: { exception: data },
  });
});

export const deleteException = asyncHandler(async (req, res) => {
  const data = await exceptionsService.deleteException(
    req.user.id,
    req.params.exceptionId,
    req.user,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Schedule exception deleted successfully',
    data,
  });
});
