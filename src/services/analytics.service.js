import { getDatabase } from "../config/database.js";
import { env } from "../config/env.js";
import { COLLECTIONS } from "../database/collection-names.js";
import {
  ACCOUNT_STATUS,
  USER_ROLES,
} from "../constants/roles.js";

const db = () => getDatabase();

const APPOINTMENT_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
];

const PAYMENT_STATUSES = [
  "PENDING",
  "PAID",
  "FAILED",
  "REFUNDED",
];

const VERIFICATION_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
];

const RATING_KEYS = ["1", "2", "3", "4", "5"];

const createError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const createZeroCounts = (keys) =>
  Object.fromEntries(keys.map((key) => [key, 0]));

const toMajorUnits = (minorUnits) =>
  Math.round(Number(minorUnits) || 0) / 100;

const roundAverage = (value) => {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return 0;
  }

  return Math.round(numericValue * 100) / 100;
};

const buildAppointmentMonthExpression = (dateField = "appointmentDate") => ({
  $dateToString: {
    format: "%Y-%m",
    date: {
      $ifNull: [`$${dateField}`, "$createdAt"],
    },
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
});

const buildUtcMonthExpression = (dateExpression) => ({
  $dateToString: {
    format: "%Y-%m",
    date: dateExpression,
    timezone: "UTC",
  },
});

const feedbackCountExpression = {
  $sum: {
    $cond: [
      {
        $gt: [
          {
            $strLenCP: {
              $trim: {
                input: {
                  $convert: {
                    input: "$feedback",
                    to: "string",
                    onError: "",
                    onNull: "",
                  },
                },
              },
            },
          },
          0,
        ],
      },
      1,
      0,
    ],
  },
};

const createDateRangeFilter = (range) => {
  if (!range?.startDate || !range?.endDate) {
    return null;
  }

  return {
    $gte: range.startDate,
    $lte: range.endDate,
  };
};

const createRatingsAggregation = (matchFilter) => [
  { $match: matchFilter },
  {
    $facet: {
      summary: [
        {
          $group: {
            _id: null,
            totalRatings: { $sum: 1 },
            averageRating: { $avg: "$rating" },
            ratingsWithFeedback: feedbackCountExpression,
          },
        },
      ],
      distribution: [
        {
          $group: {
            _id: "$rating",
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ],
    },
  },
];

const mapRatingsResult = (aggregationResult) => {
  const result = aggregationResult[0] ?? {};
  const summary = result.summary?.[0] ?? {};
  const distribution = createZeroCounts(RATING_KEYS);

  for (const row of result.distribution || []) {
    const key = String(row._id);

    if (Object.hasOwn(distribution, key)) {
      distribution[key] = Number(row.count) || 0;
    }
  }

  return {
    average: roundAverage(summary.averageRating),
    total: Number(summary.totalRatings) || 0,
    withFeedback: Number(summary.ratingsWithFeedback) || 0,
    distribution,
  };
};

// Operator analytics scoped to the authenticated operator's own profile.
export const getOperatorAnalytics = async (
  userId,
  range = { startDate: null, endDate: null }
) => {
  if (!userId || typeof userId !== "string") {
    throw createError(
      "Authenticated operator is required.",
      401,
      "OPERATOR_REQUIRED"
    );
  }

  const database = db();

  const doctor = await database
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .findOne(
      {
        userId,
        verificationStatus: "APPROVED",
        accountStatus: ACCOUNT_STATUS.ACTIVE,
      },
      {
        projection: {
          _id: 1,
          professionalTitle: 1,
          specialization: 1,
        },
      }
    );

  if (!doctor) {
    throw createError(
      "Active approved doctor profile not found.",
      403,
      "DOCTOR_NOT_AVAILABLE"
    );
  }

  const dateRangeFilter = createDateRangeFilter(range);

  const appointmentMatch = {
    doctorId: doctor._id,
    ...(dateRangeFilter
      ? { appointmentDate: dateRangeFilter }
      : {}),
  };

  const paymentMatch = {
    doctorId: doctor._id,
    status: "PAID",
    ...(dateRangeFilter
      ? { paidAt: dateRangeFilter }
      : {}),
  };

  const ratingMatch = {
    doctorId: doctor._id,
    ...(dateRangeFilter
      ? { createdAt: dateRangeFilter }
      : {}),
  };

  const [appointmentResult, paymentResult, ratingResult] =
    await Promise.all([
      database
        .collection(COLLECTIONS.APPOINTMENTS)
        .aggregate([
          { $match: appointmentMatch },
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalAppointments: { $sum: 1 },
                  },
                },
              ],
              byStatus: [
                {
                  $group: {
                    _id: "$status",
                    count: { $sum: 1 },
                  },
                },
              ],
              monthlyVolume: [
                {
                  $addFields: {
                    month: buildAppointmentMonthExpression(),
                  },
                },
                {
                  $group: {
                    _id: "$month",
                    count: { $sum: 1 },
                  },
                },
                { $sort: { _id: 1 } },
                {
                  $project: {
                    _id: 0,
                    month: "$_id",
                    count: 1,
                  },
                },
              ],
            },
          },
        ])
        .toArray(),

      database
        .collection(COLLECTIONS.PAYMENTS)
        .aggregate([
          { $match: paymentMatch },
          {
            $facet: {
              summary: [
                {
                  $group: {
                    _id: null,
                    totalRevenueMinor: { $sum: "$amount" },
                    paidPayments: { $sum: 1 },
                  },
                },
              ],
              monthlyRevenue: [
                {
                  $group: {
                    _id: buildUtcMonthExpression({
                      $ifNull: ["$paidAt", "$createdAt"],
                    }),
                    revenueMinor: { $sum: "$amount" },
                    payments: { $sum: 1 },
                  },
                },
                { $sort: { _id: 1 } },
                {
                  $project: {
                    _id: 0,
                    month: "$_id",
                    revenueMinor: 1,
                    payments: 1,
                  },
                },
              ],
            },
          },
        ])
        .toArray(),

      database
        .collection(COLLECTIONS.RATINGS)
        .aggregate(createRatingsAggregation(ratingMatch))
        .toArray(),
    ]);

  const appointmentData = appointmentResult[0] ?? {};
  const appointmentSummary = appointmentData.summary?.[0] ?? {};
  const appointmentByStatus = createZeroCounts(
    APPOINTMENT_STATUSES
  );

  for (const row of appointmentData.byStatus || []) {
    const status = String(row._id);

    if (Object.hasOwn(appointmentByStatus, status)) {
      appointmentByStatus[status] = Number(row.count) || 0;
    }
  }

  const paymentData = paymentResult[0] ?? {};
  const paymentSummary = paymentData.summary?.[0] ?? {};

  return {
    doctor: {
      id: doctor._id.toString(),
      professionalTitle: doctor.professionalTitle ?? null,
      specialization: doctor.specialization ?? null,
    },

    appointments: {
      total: Number(appointmentSummary.totalAppointments) || 0,
      byStatus: appointmentByStatus,
      monthlyVolume: (appointmentData.monthlyVolume || []).map(
        (item) => ({
          month: item.month,
          count: Number(item.count) || 0,
        })
      ),
    },

    revenue: {
      total: toMajorUnits(paymentSummary.totalRevenueMinor),
      paidPayments: Number(paymentSummary.paidPayments) || 0,
      currency: env.STRIPE_CURRENCY,
      monthly: (paymentData.monthlyRevenue || []).map(
        (item) => ({
          month: item.month,
          revenue: toMajorUnits(item.revenueMinor),
          payments: Number(item.payments) || 0,
        })
      ),
    },

    ratings: mapRatingsResult(ratingResult),

    generatedAt: new Date(),
  };
};

// Platform-wide analytics available to administrators.
export const getAdminAnalytics = async (
  range = { startDate: null, endDate: null }
) => {
  const database = db();
  const dateRangeFilter = createDateRangeFilter(range);

  const appointmentMatch = dateRangeFilter
    ? { appointmentDate: dateRangeFilter }
    : {};

  const paymentStatusMatch = dateRangeFilter
    ? { createdAt: dateRangeFilter }
    : {};

  const paidPaymentMatch = {
    status: "PAID",
    ...(dateRangeFilter ? { paidAt: dateRangeFilter } : {}),
  };

  const ratingMatch = dateRangeFilter
    ? { createdAt: dateRangeFilter }
    : {};

  const appointmentLookupMatch = dateRangeFilter
    ? [{ $match: { appointmentDate: dateRangeFilter } }]
    : [];

  const paidPaymentLookupMatch = dateRangeFilter
    ? [{ $match: { paidAt: dateRangeFilter } }]
    : [];

  const [
    userRows,
    doctorRows,
    appointmentResult,
    paymentStatusResult,
    paidPaymentResult,
    departmentCountResult,
    topDepartmentResult,
    ratingResult,
  ] = await Promise.all([
    database
      .collection("user")
      .aggregate([
        {
          $group: {
            _id: {
              role: "$role",
              status: "$status",
            },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.DOCTOR_PROFILES)
      .aggregate([
        {
          $group: {
            _id: {
              verificationStatus: "$verificationStatus",
              accountStatus: "$accountStatus",
            },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.APPOINTMENTS)
      .aggregate([
        { $match: appointmentMatch },
        {
          $facet: {
            summary: [
              {
                $group: {
                  _id: null,
                  totalAppointments: { $sum: 1 },
                },
              },
            ],
            byStatus: [
              {
                $group: {
                  _id: "$status",
                  count: { $sum: 1 },
                },
              },
            ],
            monthlyVolume: [
              {
                $addFields: {
                  month: buildAppointmentMonthExpression(),
                },
              },
              {
                $group: {
                  _id: "$month",
                  count: { $sum: 1 },
                  completed: {
                    $sum: {
                      $cond: [
                        { $eq: ["$status", "COMPLETED"] },
                        1,
                        0,
                      ],
                    },
                  },
                  cancelled: {
                    $sum: {
                      $cond: [
                        { $eq: ["$status", "CANCELLED"] },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
              { $sort: { _id: 1 } },
              {
                $project: {
                  _id: 0,
                  month: "$_id",
                  count: 1,
                  completed: 1,
                  cancelled: 1,
                },
              },
            ],
          },
        },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.PAYMENTS)
      .aggregate([
        { $match: paymentStatusMatch },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            amountMinor: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.PAYMENTS)
      .aggregate([
        { $match: paidPaymentMatch },
        {
          $facet: {
            summary: [
              {
                $group: {
                  _id: null,
                  amountMinor: { $sum: "$amount" },
                  count: { $sum: 1 },
                },
              },
            ],
            monthlyRevenue: [
              {
                $group: {
                  _id: buildUtcMonthExpression({
                    $ifNull: ["$paidAt", "$createdAt"],
                  }),
                  amountMinor: { $sum: "$amount" },
                  payments: { $sum: 1 },
                },
              },
              { $sort: { _id: 1 } },
              {
                $project: {
                  _id: 0,
                  month: "$_id",
                  amountMinor: 1,
                  payments: 1,
                },
              },
            ],
          },
        },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.DEPARTMENTS)
      .aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            active: {
              $sum: {
                $cond: [{ $eq: ["$isActive", true] }, 1, 0],
              },
            },
          },
        },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.DOCTOR_PROFILES)
      .aggregate([
        {
          $group: {
            _id: "$departmentId",
            doctorIds: { $push: "$_id" },
            doctorCount: { $sum: 1 },
            approvedDoctorCount: {
              $sum: {
                $cond: [
                  { $eq: ["$verificationStatus", "APPROVED"] },
                  1,
                  0,
                ],
              },
            },
            activeApprovedDoctorCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$verificationStatus", "APPROVED"] },
                      {
                        $eq: [
                          "$accountStatus",
                          ACCOUNT_STATUS.ACTIVE,
                        ],
                      },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
        {
          $lookup: {
            from: COLLECTIONS.DEPARTMENTS,
            localField: "_id",
            foreignField: "_id",
            as: "department",
          },
        },
        {
          $unwind: {
            path: "$department",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $lookup: {
            from: COLLECTIONS.APPOINTMENTS,
            let: { doctorIds: "$doctorIds" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $in: ["$doctorId", "$$doctorIds"],
                  },
                },
              },
              ...appointmentLookupMatch,
              {
                $group: {
                  _id: null,
                  appointmentCount: { $sum: 1 },
                  completedAppointments: {
                    $sum: {
                      $cond: [
                        { $eq: ["$status", "COMPLETED"] },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            as: "appointmentStats",
          },
        },
        {
          $lookup: {
            from: COLLECTIONS.PAYMENTS,
            let: { doctorIds: "$doctorIds" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $in: ["$doctorId", "$$doctorIds"] },
                      { $eq: ["$status", "PAID"] },
                    ],
                  },
                },
              },
              ...paidPaymentLookupMatch,
              {
                $group: {
                  _id: null,
                  paidPayments: { $sum: 1 },
                  revenueMinor: { $sum: "$amount" },
                },
              },
            ],
            as: "paymentStats",
          },
        },
        {
          $project: {
            _id: 0,
            departmentId: "$_id",
            name: {
              $ifNull: ["$department.name", "Unassigned"],
            },
            slug: { $ifNull: ["$department.slug", null] },
            isActive: {
              $ifNull: ["$department.isActive", false],
            },
            doctorCount: 1,
            approvedDoctorCount: 1,
            activeApprovedDoctorCount: 1,
            appointmentCount: {
              $ifNull: [
                {
                  $arrayElemAt: [
                    "$appointmentStats.appointmentCount",
                    0,
                  ],
                },
                0,
              ],
            },
            completedAppointments: {
              $ifNull: [
                {
                  $arrayElemAt: [
                    "$appointmentStats.completedAppointments",
                    0,
                  ],
                },
                0,
              ],
            },
            paidPayments: {
              $ifNull: [
                {
                  $arrayElemAt: [
                    "$paymentStats.paidPayments",
                    0,
                  ],
                },
                0,
              ],
            },
            revenueMinor: {
              $ifNull: [
                {
                  $arrayElemAt: [
                    "$paymentStats.revenueMinor",
                    0,
                  ],
                },
                0,
              ],
            },
          },
        },
        {
          $sort: {
            appointmentCount: -1,
            doctorCount: -1,
            name: 1,
          },
        },
        { $limit: 10 },
      ])
      .toArray(),

    database
      .collection(COLLECTIONS.RATINGS)
      .aggregate(createRatingsAggregation(ratingMatch))
      .toArray(),
  ]);

  const usersByRole = createZeroCounts(Object.values(USER_ROLES));
  const usersByStatus = createZeroCounts(
    Object.values(ACCOUNT_STATUS)
  );
  let totalUsers = 0;

  for (const row of userRows) {
    const count = Number(row.count) || 0;
    const role = row._id?.role;
    const status = row._id?.status;

    totalUsers += count;

    if (role && Object.hasOwn(usersByRole, role)) {
      usersByRole[role] += count;
    }

    if (status && Object.hasOwn(usersByStatus, status)) {
      usersByStatus[status] += count;
    }
  }

  const doctorsByVerification = createZeroCounts(
    VERIFICATION_STATUSES
  );
  const doctorsByAccount = createZeroCounts(
    Object.values(ACCOUNT_STATUS)
  );
  let totalDoctors = 0;
  let approvedActiveDoctors = 0;

  for (const row of doctorRows) {
    const count = Number(row.count) || 0;
    const verificationStatus = row._id?.verificationStatus;
    const accountStatus = row._id?.accountStatus;

    totalDoctors += count;

    if (
      verificationStatus &&
      Object.hasOwn(doctorsByVerification, verificationStatus)
    ) {
      doctorsByVerification[verificationStatus] += count;
    }

    if (
      accountStatus &&
      Object.hasOwn(doctorsByAccount, accountStatus)
    ) {
      doctorsByAccount[accountStatus] += count;
    }

    if (
      verificationStatus === "APPROVED" &&
      accountStatus === ACCOUNT_STATUS.ACTIVE
    ) {
      approvedActiveDoctors += count;
    }
  }

  const appointmentData = appointmentResult[0] ?? {};
  const appointmentSummary = appointmentData.summary?.[0] ?? {};
  const appointmentsByStatus = createZeroCounts(
    APPOINTMENT_STATUSES
  );

  for (const row of appointmentData.byStatus || []) {
    const status = String(row._id);

    if (Object.hasOwn(appointmentsByStatus, status)) {
      appointmentsByStatus[status] = Number(row.count) || 0;
    }
  }

  const paidPaymentData = paidPaymentResult[0] ?? {};
  const paidSummary = paidPaymentData.summary?.[0] ?? {};
  const paymentsByStatus = Object.fromEntries(
    PAYMENT_STATUSES.map((status) => [
      status,
      { count: 0, amount: 0 },
    ])
  );
  let totalPayments = 0;

  for (const row of paymentStatusResult || []) {
    const status = String(row._id);
    const count = Number(row.count) || 0;

    totalPayments += count;

    if (Object.hasOwn(paymentsByStatus, status)) {
      paymentsByStatus[status] = {
        count,
        amount: toMajorUnits(row.amountMinor),
      };
    }
  }

  const departmentCount = departmentCountResult[0] ?? {};

  const topDepartments = topDepartmentResult.map((department) => ({
    departmentId: department.departmentId
      ? department.departmentId.toString()
      : null,
    name: department.name,
    slug: department.slug,
    isActive: Boolean(department.isActive),
    doctorCount: Number(department.doctorCount) || 0,
    approvedDoctorCount:
      Number(department.approvedDoctorCount) || 0,
    activeApprovedDoctorCount:
      Number(department.activeApprovedDoctorCount) || 0,
    appointmentCount: Number(department.appointmentCount) || 0,
    completedAppointments:
      Number(department.completedAppointments) || 0,
    paidPayments: Number(department.paidPayments) || 0,
    totalRevenue: toMajorUnits(department.revenueMinor),
  }));

  return {
    users: {
      total: totalUsers,
      byRole: usersByRole,
      active: usersByStatus[ACCOUNT_STATUS.ACTIVE],
      suspended: usersByStatus[ACCOUNT_STATUS.SUSPENDED],
    },

    doctors: {
      total: totalDoctors,
      approvedActive: approvedActiveDoctors,
      verification: doctorsByVerification,
      account: doctorsByAccount,
    },

    appointments: {
      total: Number(appointmentSummary.totalAppointments) || 0,
      byStatus: appointmentsByStatus,
      monthlyVolume: (appointmentData.monthlyVolume || []).map(
        (item) => ({
          month: item.month,
          count: Number(item.count) || 0,
          completed: Number(item.completed) || 0,
          cancelled: Number(item.cancelled) || 0,
        })
      ),
    },

    payments: {
      total: totalPayments,
      successful: Number(paidSummary.count) || 0,
      totalRevenue: toMajorUnits(paidSummary.amountMinor),
      currency: env.STRIPE_CURRENCY,
      byStatus: paymentsByStatus,
      monthlyRevenue: (paidPaymentData.monthlyRevenue || []).map(
        (item) => ({
          month: item.month,
          revenue: toMajorUnits(item.amountMinor),
          payments: Number(item.payments) || 0,
        })
      ),
    },

    departments: {
      total: Number(departmentCount.total) || 0,
      active: Number(departmentCount.active) || 0,
      top: topDepartments,
    },

    ratings: mapRatingsResult(ratingResult),

    generatedAt: new Date(),
  };
};
