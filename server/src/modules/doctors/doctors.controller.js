import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as doctorsService from './doctors.service.js';

export const listDoctors = asyncHandler(async (req, res) => {
  const result = await doctorsService.discoverDoctors(req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Doctors retrieved successfully',
    data: result,
  });
});

export const getDoctorById = asyncHandler(async (req, res) => {
  const result = await doctorsService.getDoctorById(req.params.id, req.user || null);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Doctor profile retrieved successfully',
    data: result,
  });
});
