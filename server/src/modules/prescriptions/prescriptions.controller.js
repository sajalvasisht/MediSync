import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as prescriptionsService from './prescriptions.service.js';

export const createPrescription = asyncHandler(async (req, res) => {
  const prescription = await prescriptionsService.createPrescription(req.user, req.body, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Prescription created successfully',
    data: { prescription },
  });
});

export const listMyPrescriptions = asyncHandler(async (req, res) => {
  const result = await prescriptionsService.listMyPrescriptions(req.user, req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Prescriptions retrieved successfully',
    data: result,
  });
});

export const getPrescription = asyncHandler(async (req, res) => {
  const prescription = await prescriptionsService.getPrescriptionById(req.user, req.params.id, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Prescription retrieved successfully',
    data: { prescription },
  });
});

export const downloadPrescriptionPdf = asyncHandler(async (req, res) => {
  const { buffer, filename } = await prescriptionsService.getPrescriptionPdf(
    req.user,
    req.params.id,
    { ip: req.ip },
  );

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(buffer);
});

export const verifyPrescription = asyncHandler(async (req, res) => {
  const verification = await prescriptionsService.verifyPrescriptionCode(req.params.code);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Prescription verification completed',
    data: { verification },
  });
});
