import {
  getAdminPayments,
  getAdminPaymentDetails,
  refundAdminPayment,
} from "../services/admin-payment.service.js";

export const getPayments = async (req, res, next) => {
  try {
    const result = await getAdminPayments(req.query);

    return res.status(200).json({
      success: true,
      message: "Payments retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const getPaymentDetails = async (req, res, next) => {
  try {
    const result = await getAdminPaymentDetails(
      req.params.paymentId
    );

    return res.status(200).json({
      success: true,
      message: "Payment details retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const refundPayment = async (req, res, next) => {
  try {
    const result = await refundAdminPayment({
      paymentId: req.params.paymentId,
      adminId: req.auth.user.id,
      reason: req.body?.reason,
    });

    return res.status(200).json({
      success: true,
      message: "Refund request processed.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};