import {
  getDatabase,
} from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";

const getCollection = (name) =>
  getDatabase().collection(name);

export const getPatientDashboard = async (patientId) => {
  if (!patientId || typeof patientId !== "string") {
    const error = new Error("Authenticated patient is required.");
    error.statusCode = 401;
    throw error;
  }

  const now = new Date();

  const appointmentCollection = getCollection(
    COLLECTIONS.APPOINTMENTS
  );

  const paymentCollection = getCollection(
    COLLECTIONS.PAYMENTS
  );

  const [appointmentStats, paymentStats] = await Promise.all([
    appointmentCollection.aggregate([
      {
        $match: {
          patientId,
        },
      },
      {
        $group: {
          _id: null,

          totalAppointments: {
            $sum: 1,
          },

          pendingPaymentAppointments: {
            $sum: {
              $cond: [
                { $eq: ["$status", "PENDING_PAYMENT"] },
                1,
                0,
              ],
            },
          },

          upcomingAppointments: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "CONFIRMED"] },
                    { $gt: ["$startAt", now] },
                  ],
                },
                1,
                0,
              ],
            },
          },

          inProgressAppointments: {
            $sum: {
              $cond: [
                { $eq: ["$status", "IN_PROGRESS"] },
                1,
                0,
              ],
            },
          },

          completedAppointments: {
            $sum: {
              $cond: [
                { $eq: ["$status", "COMPLETED"] },
                1,
                0,
              ],
            },
          },

          cancelledAppointments: {
            $sum: {
              $cond: [
                { $eq: ["$status", "CANCELLED"] },
                1,
                0,
              ],
            },
          },

          expiredAppointments: {
            $sum: {
              $cond: [
                { $eq: ["$status", "EXPIRED"] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]).toArray(),

    paymentCollection.aggregate([
      {
        $match: {
          patientId,
          status: "PAID",
        },
      },
      {
        $group: {
          _id: null,

          totalPayments: {
            $sum: 1,
          },

          totalPaidAmount: {
            $sum: "$amount",
          },
        },
      },
    ]).toArray(),
  ]);

  const appointments = appointmentStats[0] ?? {};
  const payments = paymentStats[0] ?? {};

  return {
    appointments: {
      total: appointments.totalAppointments ?? 0,
      pendingPayment: appointments.pendingPaymentAppointments ?? 0,
      upcoming: appointments.upcomingAppointments ?? 0,
      inProgress: appointments.inProgressAppointments ?? 0,
      completed: appointments.completedAppointments ?? 0,
      cancelled: appointments.cancelledAppointments ?? 0,
      expired: appointments.expiredAppointments ?? 0,
    },

    payments: {
      total: payments.totalPayments ?? 0,

      // Database stores payment amounts in minor units.
      totalPaidAmount: (payments.totalPaidAmount ?? 0) / 100,
    },

    generatedAt: now,
  };
};