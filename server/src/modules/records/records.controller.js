import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as recordsService from './records.service.js';

export const listMyRecords = asyncHandler(async (req, res) => {
  const result = await recordsService.listPatientRecords(req.user, req.user._id, req.query, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Medical records retrieved successfully',
    data: result,
  });
});

export const listPatientRecords = asyncHandler(async (req, res) => {
  const result = await recordsService.listPatientRecords(
    req.user,
    req.params.patientId,
    req.query,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Patient medical records retrieved successfully',
    data: result,
  });
});

export const uploadRecord = asyncHandler(async (req, res) => {
  const record = await recordsService.createMedicalRecord(
    req.user,
    req.body,
    req.file || null,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Medical record saved successfully',
    data: { record },
  });
});

export const getRecord = asyncHandler(async (req, res) => {
  const record = await recordsService.getMedicalRecordById(req.user, req.params.id, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Medical record retrieved successfully',
    data: { record },
  });
});

export const downloadRecord = asyncHandler(async (req, res) => {
  const { buffer, mimeType, originalName } = await recordsService.downloadMedicalRecordFile({
    actor: req.user || null,
    token: req.query.token || null,
    recordId: req.params.id,
    ip: req.ip,
  });

  const safeName = originalName.replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(buffer);
});

export const deleteRecord = asyncHandler(async (req, res) => {
  const result = await recordsService.deleteMedicalRecord(req.user, req.params.id, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Medical record deleted successfully',
    data: result,
  });
});
