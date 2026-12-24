import {
  getAdminAnalytics as getAdminAnalyticsData,
  getOperatorAnalytics as getOperatorAnalyticsData,
} from "../services/analytics.service.js";

import {
  validateAnalyticsQuery,
} from "../validators/analytics.validator.js";

const sendValidationError = (res, message) =>
  res.status(400).json({
    success: false,
    message,
  });

// GET /api/v1/operators/analytics
export const getOperatorAnalytics = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateAnalyticsQuery(req.query);

    if (validation.error) {
      return sendValidationError(res, validation.error);
    }

    const analytics = await getOperatorAnalyticsData(
      req.auth.user.id,
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Analytics retrieved successfully.",
      data: analytics,
    });
  } catch (error) {
    return next(error);
  }
};

// GET /api/v1/admin/analytics
export const getAdminAnalytics = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateAnalyticsQuery(req.query);

    if (validation.error) {
      return sendValidationError(res, validation.error);
    }

    const analytics = await getAdminAnalyticsData(
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Analytics retrieved successfully.",
      data: analytics,
    });
  } catch (error) {
    return next(error);
  }
};
