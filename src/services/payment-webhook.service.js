import { ObjectId } from "mongodb";

import {
  getDatabase,
  getMongoClient,
} from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";

const getCollection = (name) =>
  getDatabase().collection(name);

const getEventCollection = () =>
  getCollection(COLLECTIONS.STRIPE_WEBHOOK_EVENTS);

const getPaymentCollection = () =>
  getCollection(COLLECTIONS.PAYMENTS);

const getAppointmentCollection = () =>
  getCollection(COLLECTIONS.APPOINTMENTS);

const getSlotCollection = () =>
  getCollection(COLLECTIONS.AVAILABILITY_SLOTS);

const getDoctorCollection = () =>
  getCollection(COLLECTIONS.DOCTOR_PROFILES);

const getAuditCollection = () =>
  getCollection(COLLECTIONS.ADMIN_AUDIT_LOGS);

const createError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

// Serialize webhook slot changes with booking and expiration.
const acquireDoctorWriteLock = async (
  doctorId,
  session
) => {
  const result = await getDoctorCollection().updateOne(
    { _id: doctorId },
    {
      $inc: {
        slotWriteVersion: 1,
      },
    },
    { session }
  );

  if (result.matchedCount !== 1) {
    throw createError(
      "Doctor record not found during payment confirmation.",
      409,
      "WEBHOOK_DOCTOR_NOT_FOUND"
    );
  }
};

const getPaymentIntentId = (session) => {
  if (typeof session.payment_intent === "string") {
    return session.payment_intent;
  }

  return session.payment_intent?.id ?? null;
};

// Validate Stripe session against our payment record.
const validateStripeSession = (
  stripeSession,
  payment
) => {
  const metadata = stripeSession.metadata ?? {};

  if (
    stripeSession.mode !== "payment" ||
    stripeSession.client_reference_id !== payment._id.toString() ||
    metadata.paymentId !== payment._id.toString() ||
    (
      metadata.appointmentId !== payment.appointmentId.toString() &&
      metadata.appointmentId !== String(payment.appointmentId)
    ) ||
    metadata.patientId !== payment.patientId
  ) {
    throw createError(
      "Stripe session identity verification failed.",
      400,
      "STRIPE_SESSION_MISMATCH"
    );
  }

  if (
    stripeSession.amount_total !== payment.amount ||
    stripeSession.currency?.toLowerCase() !==
      payment.currency.toLowerCase()
  ) {
    throw createError(
      "Stripe payment amount or currency mismatch.",
      400,
      "STRIPE_AMOUNT_MISMATCH"
    );
  }

  if (
    payment.checkoutSessionId &&
    payment.checkoutSessionId !== stripeSession.id
  ) {
    throw createError(
      "Checkout session does not match payment record.",
      400,
      "STRIPE_SESSION_MISMATCH"
    );
  }
};

// Mark paid but require reconciliation if appointment cannot be confirmed.
const markPaymentForReconciliation = async (
  payment,
  stripeSession,
  mongoSession
) => {
  const now = new Date();

  await getPaymentCollection().updateOne(
    {
      _id: payment._id,
      status: { $in: ["PENDING", "FAILED"] },
    },
    {
      $set: {
        status: "PAID",
        checkoutSessionId: stripeSession.id,
        paymentIntentId: getPaymentIntentId(stripeSession),
        paidAt: now,
        reconciliationRequired: true,
        reconciliationReason:
          "PAYMENT_SUCCEEDED_WITHOUT_APPOINTMENT_CONFIRMATION",
        reconciliationRequiredAt: now,
        updatedAt: now,
      },
    },
    { session: mongoSession }
  );
};

// Process successful Checkout Session.
const processCheckoutCompleted = async (
  stripeSession,
  mongoSession
) => {
  const paymentId = stripeSession.metadata?.paymentId;

  if (!ObjectId.isValid(paymentId)) {
    throw createError(
      "Invalid payment metadata.",
      400,
      "INVALID_PAYMENT_METADATA"
    );
  }

  const paymentCollection = getPaymentCollection();
  const appointmentCollection = getAppointmentCollection();
  const slotCollection = getSlotCollection();

  const payment = await paymentCollection.findOne(
    {
      _id: new ObjectId(paymentId),
    },
    { session: mongoSession }
  );

  if (!payment) {
    throw createError(
      "Payment record not found.",
      404,
      "PAYMENT_NOT_FOUND"
    );
  }

  validateStripeSession(stripeSession, payment);

  if (stripeSession.payment_status !== "paid") {
    return;
  }

  if (payment.status === "PAID" || payment.status === "REFUNDED") {
    return;
  }

  const now = new Date();

  // A previously failed payment may still receive a late success.
  if (payment.status !== "PENDING") {
    await markPaymentForReconciliation(
      payment,
      stripeSession,
      mongoSession
    );

    return;
  }

  let appointment = await appointmentCollection.findOne(
    {
      _id: payment.appointmentId,
      patientId: payment.patientId,
      status: "PENDING_PAYMENT",
      activePaymentId: payment._id,
      holdExpiresAt: { $gt: now },
    },
    { session: mongoSession }
  );

  if (!appointment) {
    await markPaymentForReconciliation(
      payment,
      stripeSession,
      mongoSession
    );

    return;
  }

  await acquireDoctorWriteLock(
    appointment.doctorId,
    mongoSession
  );

  // Re-read after acquiring the lock.
  appointment = await appointmentCollection.findOne(
    {
      _id: payment.appointmentId,
      patientId: payment.patientId,
      status: "PENDING_PAYMENT",
      activePaymentId: payment._id,
      holdExpiresAt: { $gt: new Date() },
    },
    { session: mongoSession }
  );

  if (!appointment) {
    await markPaymentForReconciliation(
      payment,
      stripeSession,
      mongoSession
    );

    return;
  }

  const slotUpdate = await slotCollection.updateOne(
    {
      _id: appointment.slotId,
      doctorId: appointment.doctorId,
      status: "HELD",
    },
    {
      $set: {
        status: "BOOKED",
        updatedAt: now,
      },
    },
    { session: mongoSession }
  );

  if (slotUpdate.modifiedCount !== 1) {
    throw createError(
      "Appointment slot is no longer held.",
      409,
      "SLOT_CONFIRMATION_CONFLICT"
    );
  }

  const appointmentUpdate =
    await appointmentCollection.updateOne(
      {
        _id: appointment._id,
        patientId: payment.patientId,
        status: "PENDING_PAYMENT",
        activePaymentId: payment._id,
        holdExpiresAt: { $gt: now },
      },
      {
        $set: {
          status: "CONFIRMED",
          updatedAt: now,
        },
        $unset: {
          holdExpiresAt: "",
          activePaymentId: "",
        },
      },
      { session: mongoSession }
    );

  if (appointmentUpdate.modifiedCount !== 1) {
    throw createError(
      "Appointment confirmation conflict.",
      409,
      "APPOINTMENT_CONFIRMATION_CONFLICT"
    );
  }

  const paymentUpdate = await paymentCollection.updateOne(
    {
      _id: payment._id,
      status: "PENDING",
    },
    {
      $set: {
        status: "PAID",
        checkoutSessionId: stripeSession.id,
        paymentIntentId: getPaymentIntentId(stripeSession),
        paidAt: now,
        updatedAt: now,
      },
    },
    { session: mongoSession }
  );

  if (paymentUpdate.modifiedCount !== 1) {
    throw createError(
      "Payment confirmation conflict.",
      409,
      "PAYMENT_CONFIRMATION_CONFLICT"
    );
  }
};

// Process expired or failed Checkout Sessions.
const processCheckoutFailed = async (
  stripeSession,
  mongoSession
) => {
  const paymentId = stripeSession.metadata?.paymentId;

  if (!ObjectId.isValid(paymentId)) {
    throw createError(
      "Invalid payment metadata.",
      400,
      "INVALID_PAYMENT_METADATA"
    );
  }

  const paymentCollection = getPaymentCollection();
  const appointmentCollection = getAppointmentCollection();

  const payment = await paymentCollection.findOne(
    {
      _id: new ObjectId(paymentId),
    },
    { session: mongoSession }
  );

  if (!payment) {
    throw createError(
      "Payment record not found.",
      404,
      "PAYMENT_NOT_FOUND"
    );
  }

  validateStripeSession(stripeSession, payment);

  if (payment.status !== "PENDING") {
    return;
  }

  const now = new Date();

  await paymentCollection.updateOne(
    {
      _id: payment._id,
      status: "PENDING",
    },
    {
      $set: {
        status: "FAILED",
        checkoutSessionId: stripeSession.id,
        updatedAt: now,
      },
    },
    { session: mongoSession }
  );

  // Clear only this payment's active lock.
  // The expiration worker owns expired appointment hold cleanup.
  await appointmentCollection.updateOne(
    {
      _id: payment.appointmentId,
      patientId: payment.patientId,
      status: "PENDING_PAYMENT",
      activePaymentId: payment._id,
    },
    {
      $unset: {
        activePaymentId: "",
      },
      $set: {
        updatedAt: now,
      },
    },
    { session: mongoSession }
  );
};

// Process Stripe refund events.
const processRefundEvent = async (
  stripeObject,
  eventType,
  mongoSession
) => {
  let paymentIntentId = null;
  let refundId = null;
  let refundAmount = null;
  let refundStatus = null;
  let metadata = {};
  let refundAttemptId = null;

  paymentIntentId =
    typeof stripeObject.payment_intent === "string"
      ? stripeObject.payment_intent
      : stripeObject.payment_intent?.id;

  if (eventType !== "charge.refunded") {
    refundId = stripeObject.id;
    refundAmount = stripeObject.amount;
    refundStatus = stripeObject.status;
    metadata = stripeObject.metadata || {};
    refundAttemptId = metadata.refundAttemptId || null;
  }

  if (!paymentIntentId) {
    return;
  }

  const paymentCollection = getPaymentCollection();

  const payment = await paymentCollection.findOne(
    { paymentIntentId },
    { session: mongoSession }
  );

  if (!payment) {
    return;
  }

  if (payment.status === "REFUNDED") {
    return;
  }

  // charge.refunded does not contain refund attempt metadata.
  if (eventType === "charge.refunded") {
    if (!stripeObject.refunded || !payment.stripeRefundId) {
      return;
    }

    const matchingRefund = stripeObject.refunds?.data?.find(
      (item) => item.id === payment.stripeRefundId
    );

    if (!matchingRefund || matchingRefund.status !== "succeeded") {
      return;
    }

    refundId = matchingRefund.id;
    refundAmount = matchingRefund.amount;
    refundStatus = "succeeded";
  }

  // Strictly match the current refund attempt.
  // Never allow an old attempt's event to modify a new attempt.
  const isMatchingAttempt = refundAttemptId
    ? refundAttemptId === payment.refundAttemptId
    : Boolean(
        refundId &&
        payment.stripeRefundId &&
        refundId === payment.stripeRefundId
      );

  if (!isMatchingAttempt) {
    return;
  }

  if (payment.status !== "PAID") {
    return;
  }

  // Handle failed or canceled refunds.
  if (
    refundStatus === "failed" ||
    refundStatus === "canceled"
  ) {
    await paymentCollection.updateOne(
      {
        _id: payment._id,
        status: "PAID",
        refundStatus: "PENDING",
        refundAttemptId: payment.refundAttemptId,
      },
      {
        $set: {
          refundStatus: "FAILED",
          stripeRefundId: refundId,
          refundAmount,
          updatedAt: new Date(),
        },
      },
      { session: mongoSession }
    );

    return;
  }

  // Ignore pending or unknown Stripe states.
  if (refundStatus !== "succeeded") {
    return;
  }

  // Only full refunds are supported.
  if (refundAmount !== payment.amount) {
    throw createError(
      "Stripe refund amount does not match the payment amount.",
      409,
      "REFUND_AMOUNT_MISMATCH"
    );
  }

  if (payment.refundStatus !== "PENDING") {
    return;
  }

  const now = new Date();

  const adminId =
    metadata.adminId || payment.refundAdminId || null;

  // Resolve reconciliation only after a confirmed full refund.
  const reconciliationUpdate =
    payment.reconciliationRequired === true
      ? {
          reconciliationRequired: false,
          reconciliationResolvedAt: now,
          reconciliationResolution: "FULL_REFUND",
          reconciledBy: adminId,
        }
      : {};

  const update = await paymentCollection.updateOne(
    {
      _id: payment._id,
      status: "PAID",
      refundStatus: "PENDING",
      refundAttemptId: payment.refundAttemptId,
    },
    {
      $set: {
        status: "REFUNDED",
        refundStatus: "SUCCEEDED",
        stripeRefundId: refundId,
        refundAmount,
        refundedAt: now,
        updatedAt: now,
        ...reconciliationUpdate,
      },
    },
    { session: mongoSession }
  );

  if (update.modifiedCount !== 1) {
    const current = await paymentCollection.findOne(
      { _id: payment._id },
      { session: mongoSession }
    );

    if (
      current?.status !== "REFUNDED" ||
      current?.stripeRefundId !== refundId
    ) {
      throw createError(
        "Refund confirmation state conflict.",
        409,
        "REFUND_STATE_CONFLICT"
      );
    }

    return;
  }

  if (adminId) {
    await getAuditCollection().insertOne(
      {
        adminId,
        action: "PAYMENT_REFUNDED",
        targetType: "PAYMENT",
        targetId: payment._id,
        before: {
          status: payment.status,
          refundStatus: payment.refundStatus || null,
        },
        after: {
          status: "REFUNDED",
          refundStatus: "SUCCEEDED",
          stripeRefundId: refundId,
          refundAmount,
        },
        reason: payment.refundReason || null,
        createdAt: now,
      },
      { session: mongoSession }
    );
  }
};

// Main webhook event processor.
export const processStripeWebhookEvent = async (
  stripeEvent
) => {
  if (!stripeEvent?.id || !stripeEvent?.type) {
    throw createError(
      "Invalid Stripe event.",
      400,
      "INVALID_STRIPE_EVENT"
    );
  }

  const eventCollection = getEventCollection();
  const mongoSession = getMongoClient().startSession();

  try {
    await mongoSession.withTransaction(async () => {
      const existingEvent = await eventCollection.findOne(
        {
          eventId: stripeEvent.id,
        },
        { session: mongoSession }
      );

      if (existingEvent?.processed) {
        return;
      }

      if (!existingEvent) {
        await eventCollection.insertOne(
          {
            eventId: stripeEvent.id,
            eventType: stripeEvent.type,
            processed: false,
            createdAt: new Date(),
          },
          { session: mongoSession }
        );
      }

      const stripeObject = stripeEvent.data?.object;

      switch (stripeEvent.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
          if (stripeObject?.payment_status === "paid") {
            await processCheckoutCompleted(
              stripeObject,
              mongoSession
            );
          }
          break;

        case "checkout.session.expired":
        case "checkout.session.async_payment_failed":
          await processCheckoutFailed(
            stripeObject,
            mongoSession
          );
          break;

        case "refund.created":
        case "refund.updated":
        case "refund.failed":
        case "charge.refunded":
          await processRefundEvent(
            stripeObject,
            stripeEvent.type,
            mongoSession
          );
          break;

        default:
          break;
      }

      await eventCollection.updateOne(
        {
          eventId: stripeEvent.id,
        },
        {
          $set: {
            processed: true,
            processedAt: new Date(),
          },
        },
        { session: mongoSession }
      );
    });

    return { received: true };
  } finally {
    await mongoSession.endSession();
  }
};