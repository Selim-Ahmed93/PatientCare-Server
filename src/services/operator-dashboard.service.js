import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";

export const getOperatorDashboard = async (userId) => {
  if (!userId || typeof userId !== "string") {
    const error = new Error("Authenticated operator is required.");
    error.statusCode = 401;
    throw error;
  }

  const db = getDatabase();

  const doctor = await db
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .findOne({
      userId,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    });

  if (!doctor) {
    const error = new Error(
      "Active approved doctor profile not found."
    );
    error.statusCode = 403;
    error.code = "DOCTOR_NOT_AVAILABLE";
    throw error;
  }

  const now = new Date();

  const result = await db
    .collection(COLLECTIONS.APPOINTMENTS)
    .aggregate([
      {
        $match: {
          doctorId: doctor._id,
        },
      },
      {
        $addFields: {
          localAppointmentDate: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$startAt",
              timezone: {
                $cond: [
                  {
                    $and: [
                      { $eq: [{ $type: "$timeZone" }, "string"] },
                      { $ne: ["$timeZone", ""] },
                    ],
                  },
                  "$timeZone",
                  "UTC",
                ],
              },
            },
          },
          localToday: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$$NOW",
              timezone: {
                $cond: [
                  {
                    $and: [
                      { $eq: [{ $type: "$timeZone" }, "string"] },
                      { $ne: ["$timeZone", ""] },
                    ],
                  },
                  "$timeZone",
                  "UTC",
                ],
              },
            },
          },
        },
      },
      {
        $group: {
          _id: null,

          todayAppointments: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$localAppointmentDate", "$localToday"] },
                    {
                      $in: [
                        "$status",
                        ["CONFIRMED", "IN_PROGRESS", "COMPLETED"],
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },

          waitingAppointments: {
            $sum: {
              $cond: [
                { $eq: ["$status", "CONFIRMED"] },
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

          completedToday: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "COMPLETED"] },
                    { $eq: ["$localAppointmentDate", "$localToday"] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ])
    .toArray();

  const stats = result[0] ?? {};

  return {
    todayAppointments: stats.todayAppointments ?? 0,
    waitingAppointments: stats.waitingAppointments ?? 0,
    inProgressAppointments: stats.inProgressAppointments ?? 0,
    completedToday: stats.completedToday ?? 0,
    generatedAt: now,
  };
};