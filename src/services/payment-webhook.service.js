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
    {
      _id: doctorId,
    },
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
    metadata.appointmentId !== payment.appointmentId.toString() &&
      metadata.appointmentId !== String(payment.appointmentId) ||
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

  // A completed event does not always mean the payment succeeded.
  if (stripeSession.payment_status !== "paid") {
    return;
  }

  if (payment.status === "PAID") {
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

  // Check appointment before acquiring the doctor lock.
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

  // Serialize with appointment expiration and slot operations.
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
  // Do not release the slot here. The expiration worker
  // owns expired appointment hold cleanup.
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