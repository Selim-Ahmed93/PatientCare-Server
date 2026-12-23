import {
  getAdminUsers,
  getAdminUserDetails,
  updateAdminUserRole,
  updateAdminUserStatus,
} from "../services/admin-user.service.js";

export const getUsers = async (req, res, next) => {
  try {
    const result = await getAdminUsers(req.query);

    return res.status(200).json({
      success: true,
      message: "Users retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const getUserDetails = async (req, res, next) => {
  try {
    const result = await getAdminUserDetails(req.params.userId);

    return res.status(200).json({
      success: true,
      message: "User details retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const updateUserRole = async (req, res, next) => {
  try {
    const result = await updateAdminUserRole({
      userId: req.params.userId,
      adminId: req.auth.user.id,
      role: req.body.role,
      reason: req.body.reason,
    });

    return res.status(200).json({
      success: true,
      message: "User role updated successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const updateUserStatus = async (req, res, next) => {
  try {
    const result = await updateAdminUserStatus({
      userId: req.params.userId,
      adminId: req.auth.user.id,
      status: req.body.status,
      reason: req.body.reason,
    });

    return res.status(200).json({
      success: true,
      message: "User status updated successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};