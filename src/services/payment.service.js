import { ObjectId } from "mongodb";

import {
  getDatabase,
  getMongoClient,
} from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";
import { env } from "../config/env.js";
import { stripe, isStripeConfigured } from "../config/stripe.js";

const getCollection = (name) =>
  getDatabase().collection(name);

const getAppointmentCollection = () =>
  getCollection(COLLECTIONS.APPOINTMENTS);

const getSlotCollection = () =>
  getCollection(COLLECTIONS.AVAILABILITY_SLOTS);

const getPaymentCollection = () =>
  getCollection(COLLECTIONS.PAYMENTS);

const createError = (message, statusCode, code) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

const validateObjectId = (id, fieldName = "ID") => {
  if (!ObjectId.isValid(id)) {
    throw createError(
      `Invalid ${fieldName}.`,
      400,
      "INVALID_ID"
    );
  }

  return new ObjectId(id);
};

// Stripe amount uses the smallest currency unit.
// BDT 100 = 10000 minor units.
const getStripeAmount = (amount) => {
  const stripeAmount = Math.round(Number(amount) * 100);

  if (
    !Number.isFinite(stripeAmount) ||
    stripeAmount <= 0 ||
    !Number.isSafeInteger(stripeAmount)
  ) {
    throw createError(
      "Invalid appointment consultation fee.",
      400,
      "INVALID_PAYMENT_AMOUNT"
    );
  }

  return stripeAmount;
};

const getOrCreatePayment = async ({
  patientId,
  appointmentId,
  appointmentCollection,
  slotCollection,
  paymentCollection,
  mongoSession,
}) => {
  const now = new Date();

  const appointment = await appointmentCollection.findOne(
    {
      _id: appointmentId,
      patientId,
    },
    { session: mongoSession }
  );

  if (!appointment) {
    throw createError(
      "Appointment not found.",
      404,
      "APPOINTMENT_NOT_FOUND"
    );
  }

  if (appointment.status !== "PENDING_PAYMENT") {
    throw createError(
      "This appointment is not awaiting payment.",
      409,
      "APPOINTMENT_NOT_PAYABLE"
    );
  }

  if (
    !appointment.holdExpiresAt ||
    appointment.holdExpiresAt <= now
  ) {
    throw createError(
      "The appointment booking hold has expired.",
      409,
      "APPOINTMENT_HOLD_EXPIRED"
    );
  }

  const slot = await slotCollection.findOne(
    {
      _id: appointment.slotId,
      doctorId: appointment.doctorId,
      status: "HELD",
    },
    { session: mongoSession }
  );

  if (!slot) {
    throw createError(
      "The appointment slot is no longer held.",
      409,
      "SLOT_NOT_HELD"
    );
  }

  // Reuse an existing pending payment after a retry/restart.
  if (
    appointment.activePaymentId &&
    ObjectId.isValid(appointment.activePaymentId)
  ) {
    const activePaymentId = new ObjectId(
      appointment.activePaymentId
    );

    const activePayment = await paymentCollection.findOne(
      {
        _id: activePaymentId,
        appointmentId: appointment._id,
        patientId,
        status: "PENDING",
      },
      { session: mongoSession }
    );

    if (activePayment) {
      return {
        appointment,
        payment: activePayment,
      };
    }
  }

  const paymentId = new ObjectId();

  // IMPORTANT:
  // Do not initialize unique sparse-index fields with null.
  // Add these fields only when actual Stripe IDs are available.
  const paymentDocument = {
    _id: paymentId,

    appointmentId: appointment._id,
    patientId: appointment.patientId,
    doctorId: appointment.doctorId,

    amount: getStripeAmount(appointment.consultationFee),
    currency: env.STRIPE_CURRENCY,

    status: "PENDING",
    provider: "STRIPE",

    createdAt: now,
    updatedAt: now,
    paidAt: null,
    refundedAt: null,
  };

  const activePaymentCondition =
    appointment.activePaymentId
      ? { activePaymentId: appointment.activePaymentId }
      : {
          $or: [
            { activePaymentId: { $exists: false } },
            { activePaymentId: null },
          ],
        };

  const appointmentUpdate =
    await appointmentCollection.updateOne(
      {
        _id: appointment._id,
        patientId,
        status: "PENDING_PAYMENT",
        holdExpiresAt: { $gt: now },
        ...activePaymentCondition,
      },
      {
        $set: {
          activePaymentId: paymentId,
          updatedAt: now,
        },
      },
      { session: mongoSession }
    );

  if (appointmentUpdate.modifiedCount !== 1) {
    throw createError(
      "Another payment operation is in progress.",
      409,
      "PAYMENT_CREATION_CONFLICT"
    );
  }

  await paymentCollection.insertOne(
    paymentDocument,
    { session: mongoSession }
  );

  return {
    appointment,
    payment: paymentDocument,
  };
};

// POST /api/v1/payments/checkout-session
export const createCheckoutSession = async (
  patientId,
  appointmentId
) => {
  if (!patientId || typeof patientId !== "string") {
    throw createError(
      "Authenticated patient is required.",
      401,
      "UNAUTHORIZED"
    );
  }

  if (!isStripeConfigured) {
    throw createError(
      "Payment service is not configured.",
      503,
      "PAYMENT_SERVICE_UNAVAILABLE"
    );
  }

  const appointmentObjectId = validateObjectId(
    appointmentId,
    "appointment ID"
  );

  const appointmentCollection = getAppointmentCollection();
  const slotCollection = getSlotCollection();
  const paymentCollection = getPaymentCollection();

  const mongoSession = getMongoClient().startSession();

  let appointment;
  let payment;

  try {
    await mongoSession.withTransaction(async () => {
      const result = await getOrCreatePayment({
        patientId,
        appointmentId: appointmentObjectId,
        appointmentCollection,
        slotCollection,
        paymentCollection,
        mongoSession,
      });

      appointment = result.appointment;
      payment = result.payment;
    });

    let stripeSession;

    // Reuse an already-created Stripe session if its ID was saved.
    if (payment.checkoutSessionId) {
      stripeSession = await stripe.checkout.sessions.retrieve(
        payment.checkoutSessionId
      );
    } else {
      stripeSession = await stripe.checkout.sessions.create(
        {
          mode: "payment",

          line_items: [
            {
              price_data: {
                currency: payment.currency,
                unit_amount: payment.amount,

                product_data: {
                  name: "PatientCare Doctor Consultation",
                  description: `Appointment ${appointment._id}`,
                },
              },

              quantity: 1,
            },
          ],

          metadata: {
            paymentId: payment._id.toString(),
            appointmentId: appointment._id.toString(),
            patientId,
          },

          client_reference_id: payment._id.toString(),

          success_url:
            `${env.FRONTEND_URL}/payment/success` +
            "?session_id={CHECKOUT_SESSION_ID}",

          cancel_url:
            `${env.FRONTEND_URL}/payment/cancel`,

          // Stripe requires at least 30 minutes.
          expires_at:
            Math.floor(Date.now() / 1000) + 30 * 60,
        },
        {
          idempotencyKey:
            `patientcare-payment-${payment._id}`,
        }
      );
    }

    if (!stripeSession.url) {
      throw createError(
        "The checkout session is no longer available.",
        409,
        "CHECKOUT_SESSION_UNAVAILABLE"
      );
    }

    // Save the Stripe session ID.
    await paymentCollection.updateOne(
      {
        _id: payment._id,
        status: "PENDING",
      },
      {
        $set: {
          checkoutSessionId: stripeSession.id,
          updatedAt: new Date(),
        },
      }
    );

    return {
      paymentId: payment._id.toString(),
      checkoutUrl: stripeSession.url,
    };
  } catch (error) {
    if (error.statusCode) {
      throw error;
    }

    console.error(
      "Stripe Checkout Session operation failed:",
      error.message
    );

    // Do not mark payment FAILED here.
    // Stripe may have created the session even if the request
    // or subsequent database update failed.

    throw createError(
      "Unable to create or retrieve payment session. Please retry.",
      502,
      "CHECKOUT_SESSION_OPERATION_FAILED"
    );
  } finally {
    await mongoSession.endSession();
  }
};

// GET /api/v1/payments/me
export const getMyPayments = async (
  patientId,
  { page = 1, limit = 10 } = {}
) => {
  if (!patientId || typeof patientId !== "string") {
    throw createError(
      "Authenticated patient is required.",
      401,
      "UNAUTHORIZED"
    );
  }

  const currentPage = Number(page);
  const pageSize = Number(limit);

  if (
    !Number.isInteger(currentPage) ||
    currentPage < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 50
  ) {
    throw createError(
      "Page must be a positive integer and limit must be between 1 and 50.",
      400,
      "INVALID_PAGINATION"
    );
  }

  const paymentCollection = getPaymentCollection();
  const filter = { patientId };

  const [payments, total] = await Promise.all([
    paymentCollection
      .find(filter, {
        projection: {
          _id: 1,
          appointmentId: 1,
          doctorId: 1,
          amount: 1,
          currency: 1,
          status: 1,
          provider: 1,
          createdAt: 1,
          updatedAt: 1,
          paidAt: 1,
          refundedAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip((currentPage - 1) * pageSize)
      .limit(pageSize)
      .toArray(),

    paymentCollection.countDocuments(filter),
  ]);

  return {
    payments: payments.map((payment) => ({
      ...payment,
      _id: payment._id.toString(),
      appointmentId: payment.appointmentId.toString(),
      doctorId: payment.doctorId.toString(),
      amount: payment.amount / 100,
    })),

    pagination: {
      page: currentPage,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};