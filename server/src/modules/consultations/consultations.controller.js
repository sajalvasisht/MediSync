import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as consultationService from './consultation.service.js';

export const issueToken = asyncHandler(async (req, res) => {
  const result = await consultationService.issueConsultationToken(req.user, req.params.id, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Consultation room token issued',
    data: result,
  });
});

export const join = asyncHandler(async (req, res) => {
  const result = await consultationService.joinConsultation(req.user, req.params.id, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Joined consultation room',
    data: result,
  });
});

export const end = asyncHandler(async (req, res) => {
  const consultation = await consultationService.endConsultation(
    req.user,
    req.params.id,
    req.body,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Consultation ended',
    data: { consultation },
  });
});

export const getOne = asyncHandler(async (req, res) => {
  const consultation = await consultationService.getConsultation(req.user, req.params.id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Consultation retrieved',
    data: { consultation },
  });
});
