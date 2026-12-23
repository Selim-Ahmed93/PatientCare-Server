import { getDatabase } from "../config/database.js";
import { env } from "../config/env.js";
import { COLLECTIONS } from "../database/collection-names.js";

const db = () => getDatabase();

export const getAdminDashboardStats = async () => {
  const database = db();

  const users = database.collection("user");
  const doctors = database.collection(COLLECTIONS.DOCTOR_PROFILES);
  const appointments = database.collection(COLLECTIONS.APPOINTMENTS);
  const payments = database.collection(COLLECTIONS.PAYMENTS);

  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    totalDoctors,
    pendingDoctors,
    approvedDoctors,
    suspendedDoctors,
    appointmentStats,
    paymentStats,
  ] = await Promise.all([
    users.countDocuments(),

    users.countDocuments({ status: "ACTIVE" }),

    users.countDocuments({ status: "SUSPENDED" }),

    doctors.countDocuments(),

    doctors.countDocuments({ verificationStatus: "PENDING" }),

    doctors.countDocuments({ verificationStatus: "APPROVED" }),

    doctors.countDocuments({ accountStatus: "SUSPENDED" }),

    appointments.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
    ]).toArray(),

    payments.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          amount: { $sum: "$amount" },
        },
      },
    ]).toArray(),
  ]);

  const appointmentCounts = Object.fromEntries(
    appointmentStats.map((item) => [item._id, item.count])
  );

  const paymentCounts = Object.fromEntries(
    paymentStats.map((item) => [item._id, item])
  );

  const paidPayments = paymentCounts.PAID ?? {
    count: 0,
    amount: 0,
  };

  return {
    users: {
      total: totalUsers,
      active: activeUsers,
      suspended: suspendedUsers,
    },

    doctors: {
      total: totalDoctors,
      pending: pendingDoctors,
      approved: approvedDoctors,
      suspended: suspendedDoctors,
    },

    appointments: {
      total: Object.values(appointmentCounts).reduce(
        (total, count) => total + count,
        0
      ),
      pendingPayment: appointmentCounts.PENDING_PAYMENT ?? 0,
      confirmed: appointmentCounts.CONFIRMED ?? 0,
      inProgress: appointmentCounts.IN_PROGRESS ?? 0,
      completed: appointmentCounts.COMPLETED ?? 0,
      cancelled: appointmentCounts.CANCELLED ?? 0,
      expired: appointmentCounts.EXPIRED ?? 0,
    },

    payments: {
      total: paymentStats.reduce(
        (total, item) => total + item.count,
        0
      ),
      pending: paymentCounts.PENDING?.count ?? 0,
      paid: paidPayments.count,
      failed: paymentCounts.FAILED?.count ?? 0,
      totalRevenue: paidPayments.amount / 100,
      currency: env.STRIPE_CURRENCY,
    },

    generatedAt: new Date(),
  };
};