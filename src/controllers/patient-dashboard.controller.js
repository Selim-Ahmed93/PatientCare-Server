import {
  getPatientDashboard,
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
      });
    }

    return next(error);
  }
};