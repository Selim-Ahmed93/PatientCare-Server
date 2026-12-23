import {
  createCheckoutSession,
  getMyPayments,
} from "../services/payment.service.js";

const sendError = (res, status, message) => {
  return res.status(status).json({
    success: false,
    message,
  });
};

export const createCheckout = async (req, res, next) => {
  try {
    const { appointmentId } = req.body ?? {};

    if (
      typeof appointmentId !== "string" ||
      !appointmentId.trim()
    ) {
      return sendError(
        res,
        400,
        "A valid appointment ID is required."
      );
    }

    const result = await createCheckoutSession(
      req.auth.user.id,
      appointmentId
    );

    return res.status(201).json({
      success: true,
      message: "Checkout session created successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return sendError(
        res,
        error.statusCode,
        error.message
      );
    }

    return next(error);
  }
};

export const listMyPayments = async (req, res, next) => {
  try {
    const result = await getMyPayments(
      req.auth.user.id,
      {
        page: req.query.page,
        limit: req.query.limit,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Payment history retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return sendError(
        res,
        error.statusCode,
        error.message
      );
    }

    return next(error);
  }
};