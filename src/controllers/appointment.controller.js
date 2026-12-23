import {
  createAppointment,
  getMyAppointments,
  getAppointmentById,
  cancelAppointment,
  getDoctorAppointments,
  startAppointment,
  completeAppointment,
  getAdminAppointments,
} from "../services/appointment.service.js";

import {
  validateCreateAppointment,
  validateCancellation,
  validateAppointmentFilters,
} from "../validators/appointment.validator.js";

const sendError = (res, status, message) => {
  return res.status(status).json({
    success: false,
    message,
  });
};

const handleServiceError = (error, res, next) => {
  // Known application errors.
  if (error.statusCode) {
    return sendError(
      res,
      error.statusCode,
      error.message
    );
  }

  // MongoDB duplicate key.
  if (error.code === 11000) {
    return sendError(
      res,
      409,
      "This slot already has an active appointment."
    );
  }

  // MongoDB transaction/write conflicts.
  if (
    error.code === 112 ||
    error.code === 244 ||
    error.code === 251 ||
    error.hasErrorLabel?.("TransientTransactionError") ||
    error.hasErrorLabel?.("UnknownTransactionCommitResult")
  ) {
    return sendError(
      res,
      409,
      "A concurrent booking operation caused a conflict. Please retry."
    );
  }

  // MongoDB server unavailable.
  if (
    error.name === "MongoServerSelectionError" ||
    error.name === "MongoNetworkError" ||
    error.name === "MongoNetworkTimeoutError"
  ) {
    return sendError(
      res,
      503,
      "Database service is temporarily unavailable."
    );
  }

  return next(error);
};

// POST /api/v1/appointments
export const bookAppointment = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateCreateAppointment(
      req.body
    );

    if (validation.error) {
      return sendError(
        res,
        400,
        validation.error
      );
    }

    const appointment = await createAppointment(
      req.auth.user.id,
      validation.data.slotId
    );

    return res.status(201).json({
      success: true,
      message: "Appointment reserved successfully. Complete payment before the hold expires.",
      data: appointment,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// GET /api/v1/appointments/me
export const listMyAppointments = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateAppointmentFilters(
      req.query
    );

    if (validation.error) {
      return sendError(
        res,
        400,
        validation.error
      );
    }

    const appointments = await getMyAppointments(
      req.auth.user.id,
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Your appointments retrieved successfully.",
      data: appointments,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// GET /api/v1/appointments/:appointmentId
export const getAppointmentDetails = async (
  req,
  res,
  next
) => {
  try {
    const appointment = await getAppointmentById(
      req.params.appointmentId,
      req.auth.user.id,
      req.auth.user.role
    );

    return res.status(200).json({
      success: true,
      message: "Appointment details retrieved successfully.",
      data: appointment,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// PATCH /api/v1/appointments/:appointmentId/cancel
export const cancelMyAppointment = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateCancellation(
      req.body
    );

    if (validation.error) {
      return sendError(
        res,
        400,
        validation.error
      );
    }

    const appointment = await cancelAppointment(
      req.auth.user.id,
      req.params.appointmentId,
      validation.data.cancellationReason ?? null
    );

    return res.status(200).json({
      success: true,
      message: "Appointment cancelled successfully.",
      data: appointment,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// GET /api/v1/appointments/doctor/me
export const listDoctorAppointments = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateAppointmentFilters(
      req.query
    );

    if (validation.error) {
      return sendError(
        res,
        400,
        validation.error
      );
    }

    const appointments = await getDoctorAppointments(
      req.auth.user.id,
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Doctor appointments retrieved successfully.",
      data: appointments,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// PATCH /api/v1/appointments/:appointmentId/start
export const startDoctorAppointment = async (
  req,
  res,
  next
) => {
  try {
    const appointment = await startAppointment(
      req.auth.user.id,
      req.params.appointmentId
    );

    return res.status(200).json({
      success: true,
      message: "Appointment started successfully.",
      data: appointment,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// PATCH /api/v1/appointments/:appointmentId/complete
export const completeDoctorAppointment = async (
  req,
  res,
  next
) => {
  try {
    const appointment = await completeAppointment(
      req.auth.user.id,
      req.params.appointmentId
    );

    return res.status(200).json({
      success: true,
      message: "Appointment completed successfully.",
      data: appointment,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// GET /api/v1/admin/appointments
export const listAdminAppointments = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateAppointmentFilters(
      req.query
    );

    if (validation.error) {
      return sendError(
        res,
        400,
        validation.error
      );
    }

    const appointments = await getAdminAppointments(
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "All appointments retrieved successfully.",
      data: appointments,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};