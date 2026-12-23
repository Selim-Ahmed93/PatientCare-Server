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
          totalAppointments: { $sum: 1 },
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
          totalPayments: { $sum: 1 },
          totalPaidAmount: { $sum: "$amount" },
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
      totalPaidAmount: (payments.totalPaidAmount ?? 0) / 100,
    },

    generatedAt: now,
  };
};

// Get upcoming confirmed appointments for the authenticated patient.
export const getUpcomingAppointments = async (
  patientId,
  query = {}
) => {
  if (!patientId || typeof patientId !== "string") {
    const error = new Error("Authenticated patient is required.");
    error.statusCode = 401;
    throw error;
  }

  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 10 : Number(query.limit);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    const error = new Error(
      "Page must be a positive integer and limit must be between 1 and 100."
    );
    error.statusCode = 400;
    error.code = "INVALID_PAGINATION";
    throw error;
  }

  const now = new Date();

  const result = await getCollection(
    COLLECTIONS.APPOINTMENTS
  ).aggregate([
    {
      $match: {
        patientId,
        status: "CONFIRMED",
        startAt: { $gt: now },
      },
    },
    {
      $sort: {
        startAt: 1,
      },
    },
    {
      $facet: {
        metadata: [
          { $count: "total" },
        ],
        appointments: [
          { $skip: (page - 1) * limit },
          { $limit: limit },

          {
            $lookup: {
              from: COLLECTIONS.DOCTOR_PROFILES,
              localField: "doctorId",
              foreignField: "_id",
              pipeline: [
                {
                  $project: {
                    professionalTitle: 1,
                    specialization: 1,
                    qualifications: 1,
                    experienceYears: 1,
                    clinicName: 1,
                    location: 1,
                    averageRating: 1,
                    totalRatings: 1,
                  },
                },
              ],
              as: "doctor",
            },
          },
          {
            $unwind: {
              path: "$doctor",
              preserveNullAndEmptyArrays: true,
            },
          },
          {
            $project: {
              _id: 1,
              doctorId: 1,
              slotId: 1,
              appointmentDate: 1,
              startAt: 1,
              endAt: 1,
              timeZone: 1,
              consultationMode: 1,
              consultationFee: 1,
              status: 1,
              createdAt: 1,
              doctor: 1,
            },
          },
        ],
      },
    },
  ]).toArray();

  const data = result[0] ?? {};
  const total = data.metadata?.[0]?.total ?? 0;

  return {
    appointments: data.appointments ?? [],
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// Get historical appointments for the authenticated patient.
export const getPatientAppointmentHistory = async (
  patientId,
  query = {}
) => {
  if (!patientId || typeof patientId !== "string") {
    const error = new Error("Authenticated patient is required.");
    error.statusCode = 401;
    throw error;
  }

  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 10 : Number(query.limit);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    const error = new Error(
      "Page must be a positive integer and limit must be between 1 and 100."
    );
    error.statusCode = 400;
    error.code = "INVALID_PAGINATION";
    throw error;
  }

  const result = await getCollection(
    COLLECTIONS.APPOINTMENTS
  ).aggregate([
    {
      $match: {
        patientId,
        status: {
          $in: ["COMPLETED", "CANCELLED", "EXPIRED"],
        },
      },
    },
    {
      $sort: {
        createdAt: -1,
        _id: -1,
      },
    },
    {
      $facet: {
        metadata: [
          { $count: "total" },
        ],
        appointments: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: COLLECTIONS.DOCTOR_PROFILES,
              localField: "doctorId",
              foreignField: "_id",
              pipeline: [
                {
                  $project: {
                    professionalTitle: 1,
                    specialization: 1,
                    qualifications: 1,
                    experienceYears: 1,
                    clinicName: 1,
                    location: 1,
                    averageRating: 1,
                    totalRatings: 1,
                  },
                },
              ],
              as: "doctor",
            },
          },
          {
            $unwind: {
              path: "$doctor",
              preserveNullAndEmptyArrays: true,
            },
          },
          {
            $project: {
              _id: 1,
              doctorId: 1,
              appointmentDate: 1,
              startAt: 1,
              endAt: 1,
              timeZone: 1,
              consultationMode: 1,
              consultationFee: 1,
              status: 1,
              cancellationReason: 1,
              createdAt: 1,
              doctor: 1,
            },
          },
        ],
      },
    },
  ]).toArray();

  const data = result[0] ?? {};
  const total = data.metadata?.[0]?.total ?? 0;

  return {
    appointments: data.appointments ?? [],
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};