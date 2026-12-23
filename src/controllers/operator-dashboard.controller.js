import {
  getOperatorDashboard,
} from "../services/operator-dashboard.service.js";

export const getMyOperatorDashboard = async (
  req,
  res,
  next
) => {
  try {
    const dashboard = await getOperatorDashboard(
      req.auth.user.id
    );

    return res.status(200).json({
      success: true,
      message: "Operator dashboard retrieved successfully.",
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