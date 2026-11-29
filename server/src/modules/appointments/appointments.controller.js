import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import * as appointmentService from './appointment.service.js';

export const createHold = asyncHandler(async (req, res) => {
  const data = await appointmentService.createBookingHold(req.user, req.body, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Appointment slot held. Confirm before the hold expires.',
    data: { appointment: data },
  });
});

export const listAppointments = asyncHandler(async (req, res) => {
  const data = await appointmentService.listAppointments(req.user, req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Appointments retrieved successfully',
    data,
  });
});

export const getAppointment = asyncHandler(async (req, res) => {
  const data = await appointmentService.getAppointment(req.user, req.params.id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Appointment retrieved successfully',
    data: { appointment: data },
  });
});

export const confirmAppointment = asyncHandler(async (req, res) => {
  const data = await appointmentService.confirmAppointment(req.user, req.params.id, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Appointment confirmed successfully',
    data: { appointment: data },
  });
});

export const cancelAppointment = asyncHandler(async (req, res) => {
  const data = await appointmentService.cancelAppointment(
    req.user,
    req.params.id,
    req.body,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Appointment cancelled successfully',
    data: { appointment: data },
  });
});

export const rescheduleAppointment = asyncHandler(async (req, res) => {
  const data = await appointmentService.rescheduleAppointment(
    req.user,
    req.params.id,
    req.body,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Appointment rescheduled successfully',
    data: { appointment: data },
  });
});

export const updateAppointmentStatus = asyncHandler(async (req, res) => {
  const data = await appointmentService.updateAppointmentStatus(
    req.user,
    req.params.id,
    req.body,
    { ip: req.ip },
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Appointment status updated successfully',
    data: { appointment: data },
  });
});
