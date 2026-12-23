import {
  getPatientDashboard,
  getUpcomingAppointments,
  getPatientAppointmentHistory,
} from "../services/patient-dashboard.service.js";

export const getMyDashboard = async (req, res, next) => {
  try {
    const dashboard = await getPatientDashboard(
      req.auth.user.id
    );

    return res.status(200).json({
      success: true,
      message: "Patient dashboard retrieved successfully.",
      data: dashboard,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        code: error.code,
      });
    }

    return next(error);
  }
};

export const getMyUpcomingAppointments = async (
  req,
  res,
  next
) => {
  try {
    const result = await getUpcomingAppointments(
      req.auth.user.id,
      req.query
    );

    return res.status(200).json({
      success: true,
      message: "Upcoming appointments retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        code: error.code,
      });
    }

    return next(error);
  }
};

export const getMyAppointmentHistory = async (
  req,
  res,
  next
) => {
  try {
    const result = await getPatientAppointmentHistory(
      req.auth.user.id,
      req.query
    );

    return res.status(200).json({
      success: true,
      message: "Appointment history retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        code: error.code,
      });
    }

    return next(error);
  }
};