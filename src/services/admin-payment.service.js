import { ObjectId } from "mongodb";
import { randomUUID } from "node:crypto";

import { getDatabase, getMongoClient } from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";
import { stripe, isStripeConfigured } from "../config/stripe.js";

const db = () => getDatabase();

const payments = () => db().collection(COLLECTIONS.PAYMENTS);

const auditLogs = () => db().collection(COLLECTIONS.ADMIN_AUDIT_LOGS);

const createError = (message, statusCode = 400, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const validateId = (id) => {
  if (!ObjectId.isValid(id)) {
    throw createError("Invalid payment ID.", 400);
  }

  return new ObjectId(id);
};

const createPaymentView = (payment) => ({
  id: payment._id.toString(),
  appointmentId: payment.appointmentId?.toString() || null,
  patientId: payment.patientId,
  doctorId: payment.doctorId?.toString() || null,
  amount: payment.amount / 100,
  amountMinor: payment.amount,
  currency: payment.currency,
  status: payment.status,
  provider: payment.provider,
  checkoutSessionId: payment.checkoutSessionId || null,
  paymentIntentId: payment.paymentIntentId || null,
  refundStatus: payment.refundStatus || null,
  stripeRefundId: payment.stripeRefundId || null,
  refundAmount:
    payment.refundAmount != null ? payment.refundAmount / 100 : null,
  refundReason: payment.refundReason || null,

  // Payment reconciliation information.
  reconciliationRequired:
    payment.reconciliationRequired === true,
  reconciliationReason:
    payment.reconciliationReason || null,
  reconciliationRequiredAt:
    payment.reconciliationRequiredAt || null,
  reconciliationResolvedAt:
    payment.reconciliationResolvedAt || null,
  reconciliationResolution:
    payment.reconciliationResolution || null,
  reconciledBy:
    payment.reconciledBy || null,

  createdAt: payment.createdAt,
  updatedAt: payment.updatedAt,
  paidAt: payment.paidAt || null,
  refundedAt: payment.refundedAt || null,
});

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = ({ page = 1, limit = 10 }) => {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);

  if (
    !Number.isInteger(parsedPage) ||
    parsedPage < 1 ||
    !Number.isInteger(parsedLimit) ||
    parsedLimit < 1 ||
    parsedLimit > 100
  ) {
    throw createError("Invalid pagination parameters.", 400);
  }

  return {
    page: parsedPage,
    limit: parsedLimit,
    skip: (parsedPage - 1) * parsedLimit,
  };
};

// Admin payment list.
export const getAdminPayments = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);

  const filter = {};
  const andConditions = [];

  if (query.status) {
    const allowedStatuses = [
      "PENDING",
      "PAID",
      "FAILED",
      "REFUNDED",
    ];

    if (!allowedStatuses.includes(query.status)) {
      throw createError("Invalid payment status.", 400);
    }

    filter.status = query.status;
  }

  if (query.refundStatus) {
    const allowedRefundStatuses = [
      "PENDING",
      "SUCCEEDED",
      "FAILED",
    ];

    if (!allowedRefundStatuses.includes(query.refundStatus)) {
      throw createError("Invalid refund status.", 400);
    }

    filter.refundStatus = query.refundStatus;
  }

  if (query.patientId) {
    filter.patientId = query.patientId;
  }

  // Filter payments by reconciliation state.
  if (query.reconciliationRequired !== undefined) {
    const reconciliationValue = query.reconciliationRequired;

    if (
      reconciliationValue !== "true" &&
      reconciliationValue !== "false" &&
      reconciliationValue !== true &&
      reconciliationValue !== false
    ) {
      throw createError(
        "Invalid reconciliation filter. Use true or false.",
        400
      );
    }

    const required = reconciliationValue === true ||
      reconciliationValue === "true";

    if (required) {
      filter.reconciliationRequired = true;
    } else {
      // Legacy payments without this field are not pending reconciliation.
      andConditions.push({
        $or: [
          { reconciliationRequired: false },
          { reconciliationRequired: { $exists: false } },
        ],
      });
    }
  }

  if (query.search) {
    const search = String(query.search).trim();

    if (search.length > 100) {
      throw createError("Search query is too long.", 400);
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");

      andConditions.push({
        $or: [
          { patientId: regex },
          { checkoutSessionId: regex },
          { paymentIntentId: regex },
          { stripeRefundId: regex },
        ],
      });
    }
  }

  if (andConditions.length > 0) {
    filter.$and = andConditions;
  }

  const [items, total] = await Promise.all([
    payments()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),

    payments().countDocuments(filter),
  ]);

  return {
    payments: items.map(createPaymentView),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// Admin payment details.
export const getAdminPaymentDetails = async (paymentId) => {
  const id = validateId(paymentId);

  const payment = await payments().findOne({
    _id: id,
  });

  if (!payment) {
    throw createError("Payment not found.", 404);
  }

  return createPaymentView(payment);
};

// Save successful refund and audit log atomically.
const finalizeSuccessfulRefund = async ({
  paymentId,
  adminId,
  refund,
  reason,
  refundAttemptId,
}) => {
  const session = getMongoClient().startSession();

  try {
    await session.withTransaction(async () => {
      const payment = await payments().findOne(
        { _id: paymentId },
        { session }
      );

      if (!payment) {
        throw createError("Payment not found.", 404);
      }

      if (
        payment.status === "REFUNDED" &&
        payment.stripeRefundId === refund.id
      ) {
        return;
      }

      const now = new Date();

      // Resolve reconciliation only after confirmed full refund.
      const reconciliationUpdate =
        payment.reconciliationRequired === true
          ? {
              reconciliationRequired: false,
              reconciliationResolvedAt: now,
              reconciliationResolution: "FULL_REFUND",
              reconciledBy: String(adminId),
            }
          : {};

      const update = await payments().updateOne(
        {
          _id: paymentId,
          status: "PAID",
          refundStatus: "PENDING",
          refundAttemptId,
        },
        {
          $set: {
            status: "REFUNDED",
            refundStatus: "SUCCEEDED",
            stripeRefundId: refund.id,
            refundAmount: refund.amount,
            refundReason: reason || null,
            refundAdminId: String(adminId),
            refundedAt: now,
            updatedAt: now,
            ...reconciliationUpdate,
          },
        },
        { session }
      );

      if (update.modifiedCount !== 1) {
        throw createError(
          "Payment refund state changed. Reconciliation is required.",
          409,
          "REFUND_STATE_CONFLICT"
        );
      }

      await auditLogs().insertOne(
        {
          adminId: String(adminId),
          action: "PAYMENT_REFUNDED",
          targetType: "PAYMENT",
          targetId: paymentId,
          before: {
            status: payment.status,
            refundStatus: payment.refundStatus || null,
          },
          after: {
            status: "REFUNDED",
            refundStatus: "SUCCEEDED",
            stripeRefundId: refund.id,
            refundAmount: refund.amount,
            reconciliationRequired:
              payment.reconciliationRequired === true
                ? false
                : payment.reconciliationRequired ?? false,
            reconciliationResolution:
              payment.reconciliationRequired === true
                ? "FULL_REFUND"
                : null,
          },
          reason: reason || null,
          createdAt: now,
        },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
};

// Full refund only.
export const refundAdminPayment = async ({
  paymentId,
  adminId,
  reason,
}) => {
  const id = validateId(paymentId);

  if (!isStripeConfigured || !stripe) {
    throw createError(
      "Stripe is not configured.",
      503,
      "STRIPE_NOT_CONFIGURED"
    );
  }

  if (reason !== undefined && typeof reason !== "string") {
    throw createError("Invalid refund reason.", 400);
  }

  const cleanReason = reason?.trim() || null;

  if (cleanReason && cleanReason.length > 500) {
    throw createError(
      "Refund reason cannot exceed 500 characters.",
      400
    );
  }

  const payment = await payments().findOne({
    _id: id,
  });

  if (!payment) {
    throw createError("Payment not found.", 404);
  }

  if (payment.status === "REFUNDED") {
    throw createError(
      "This payment has already been refunded.",
      409,
      "PAYMENT_ALREADY_REFUNDED"
    );
  }

  if (payment.status !== "PAID") {
    throw createError(
      "Only paid payments can be refunded.",
      409,
      "PAYMENT_NOT_REFUNDABLE"
    );
  }

  if (!payment.paymentIntentId) {
    throw createError(
      "Payment Intent is missing. Manual reconciliation is required.",
      409,
      "PAYMENT_INTENT_MISSING"
    );
  }

  // PENDING means the previous attempt is unresolved.
  // Only a new payment or a confirmed FAILED attempt is eligible.
  if (payment.refundStatus && payment.refundStatus !== "FAILED") {
    throw createError(
      "A refund is already processing or this payment is not eligible for another attempt.",
      409,
      "REFUND_NOT_ELIGIBLE"
    );
  }

  const refundAttemptId = randomUUID();

  // Atomically claim this payment for a new refund attempt.
  const claim = await payments().updateOne(
    {
      _id: id,
      status: "PAID",
      $or: [
        { refundStatus: { $exists: false } },
        { refundStatus: "FAILED" },
      ],
    },
    {
      $set: {
        refundStatus: "PENDING",
        refundAttemptId,
        refundReason: cleanReason,
        refundAdminId: String(adminId),

        // Clear data from the previous failed attempt.
        stripeRefundId: null,
        refundAmount: null,

        updatedAt: new Date(),
      },
    }
  );

  if (claim.matchedCount !== 1) {
    throw createError(
      "Refund is already being processed or payment state changed.",
      409,
      "REFUND_IN_PROGRESS"
    );
  }

  let refund;

  try {
    refund = await stripe.refunds.create(
      {
        payment_intent: payment.paymentIntentId,
        reason: "requested_by_customer",
        metadata: {
          paymentId: id.toString(),
          adminId: String(adminId),
          refundAttemptId,
        },
      },
      {
        idempotencyKey: `patientcare-refund-${refundAttemptId}`,
      }
    );
  } catch (error) {
    // Keep PENDING when Stripe's result is uncertain.
    // Never start another refund until reconciliation.
    console.error(
      "Stripe refund request failed:",
      error.message
    );

    throw createError(
      "Refund request could not be confirmed. The refund remains pending for safe reconciliation.",
      502,
      "REFUND_RESULT_UNCONFIRMED"
    );
  }

  // Stripe confirmed successful refund.
  if (refund.status === "succeeded") {
    if (refund.amount !== payment.amount) {
      await payments().updateOne(
        {
          _id: id,
          status: "PAID",
          refundStatus: "PENDING",
          refundAttemptId,
        },
        {
          $set: {
            stripeRefundId: refund.id,
            refundAmount: refund.amount,
            updatedAt: new Date(),
          },
        }
      );

      throw createError(
        "Stripe refund amount does not match the payment amount. Manual reconciliation is required.",
        409,
        "REFUND_AMOUNT_MISMATCH"
      );
    }

    await finalizeSuccessfulRefund({
      paymentId: id,
      adminId,
      refund,
      reason: cleanReason,
      refundAttemptId,
    });

    return {
      paymentId: id.toString(),
      refundId: refund.id,
      refundStatus: "SUCCEEDED",
      paymentStatus: "REFUNDED",
      amount: refund.amount / 100,
      currency: payment.currency,
    };
  }

  // Stripe accepted the refund but has not completed it yet.
  if (refund.status === "pending") {
    await payments().updateOne(
      {
        _id: id,
        status: "PAID",
        refundStatus: "PENDING",
        refundAttemptId,
      },
      {
        $set: {
          stripeRefundId: refund.id,
          refundAmount: refund.amount,
          updatedAt: new Date(),
        },
      }
    );

    return {
      paymentId: id.toString(),
      refundId: refund.id,
      refundStatus: "PENDING",
      paymentStatus: "PAID",
      message: "Refund is pending Stripe confirmation.",
    };
  }

  // Stripe explicitly failed or canceled the refund.
  if (
    refund.status === "failed" ||
    refund.status === "canceled"
  ) {
    await payments().updateOne(
      {
        _id: id,
        status: "PAID",
        refundStatus: "PENDING",
        refundAttemptId,
      },
      {
        $set: {
          refundStatus: "FAILED",
          stripeRefundId: refund.id,
          refundAmount: refund.amount,
          updatedAt: new Date(),
        },
      }
    );

    throw createError(
      "Stripe could not complete the refund.",
      409,
      "STRIPE_REFUND_FAILED"
    );
  }

  // Unknown Stripe states remain pending for reconciliation.
  await payments().updateOne(
    {
      _id: id,
      status: "PAID",
      refundStatus: "PENDING",
      refundAttemptId,
    },
    {
      $set: {
        stripeRefundId: refund.id,
        refundAmount: refund.amount,
        updatedAt: new Date(),
      },
    }
  );

  return {
    paymentId: id.toString(),
    refundId: refund.id,
    refundStatus: "PENDING",
    paymentStatus: "PAID",
    message: "Refund requires Stripe status confirmation.",
  };
};