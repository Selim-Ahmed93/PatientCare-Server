import { getAdminDashboardStats } from "../services/admin-dashboard.service.js";

export const getAdminDashboard = async (req, res, next) => {
  try {
    const result = await getAdminDashboardStats();

    return res.status(200).json({
      success: true,
      message: "Admin dashboard statistics retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};