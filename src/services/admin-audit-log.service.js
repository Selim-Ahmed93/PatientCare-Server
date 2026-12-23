import { ObjectId } from "mongodb";

import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";

const db = () => getDatabase();

const auditLogs = () =>
  db().collection(COLLECTIONS.ADMIN_AUDIT_LOGS);

const users = () => db().collection("user");

const ALLOWED_TARGET_TYPES = [
  "USER",
  "DOCTOR_PROFILE",
  "PAYMENT",
];

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const parsePositiveInteger = (
  value,
  defaultValue,
  maximum
) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > maximum
  ) {
    throw createError(
      `Value must be between 1 and ${maximum}.`
    );
  }

  return parsed;
};

const parseDate = (value, fieldName) => {
  if (!value) return null;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw createError(`Invalid ${fieldName}.`);
  }

  return date;
};

const createIdFilter = (field, value) => {
  const id = String(value);

  if (!/^[a-fA-F0-9]{24}$/.test(id)) {
    throw createError(`Invalid ${field}.`);
  }

  const objectId = new ObjectId(id);

  return {
    [field]: {
      $in: [objectId, objectId.toString()],
    },
  };
};

const createAuditLogView = (log, admin) => ({
  id: log._id.toString(),

  admin: log.adminId
    ? {
        id: String(log.adminId),
        name: admin?.name || null,
        email: admin?.email || null,
      }
    : null,

  action: log.action,
  targetType: log.targetType,
  targetId: String(log.targetId),

  before: log.before || null,
  after: log.after || null,

  reason: log.reason || null,
  createdAt: log.createdAt,
});

export const getAdminAuditLogs = async ({
  page = 1,
  limit = 20,
  action,
  targetType,
  adminId,
  targetId,
  startDate,
  endDate,
} = {}) => {
  const safePage = parsePositiveInteger(
    page,
    1,
    1000000
  );

  const safeLimit = parsePositiveInteger(
    limit,
    20,
    100
  );

  const filter = {};

  if (action) {
    const safeAction = String(action)
      .trim()
      .toUpperCase();

    if (!/^[A-Z0-9_]{2,80}$/.test(safeAction)) {
      throw createError("Invalid audit action.");
    }

    filter.action = safeAction;
  }

  if (targetType) {
    const safeTargetType = String(targetType)
      .trim()
      .toUpperCase();

    if (!ALLOWED_TARGET_TYPES.includes(safeTargetType)) {
      throw createError("Invalid audit target type.");
    }

    filter.targetType = safeTargetType;
  }

  if (adminId) {
    Object.assign(
      filter,
      createIdFilter("adminId", adminId)
    );
  }

  if (targetId) {
    Object.assign(
      filter,
      createIdFilter("targetId", targetId)
    );
  }

  const fromDate = parseDate(startDate, "startDate");
  const toDate = parseDate(endDate, "endDate");

  if (fromDate && toDate && fromDate > toDate) {
    throw createError(
      "startDate cannot be later than endDate."
    );
  }

  if (fromDate || toDate) {
    filter.createdAt = {};

    if (fromDate) {
      filter.createdAt.$gte = fromDate;
    }

    if (toDate) {
      filter.createdAt.$lte = toDate;
    }
  }

  const skip = (safePage - 1) * safeLimit;

  if (!Number.isSafeInteger(skip)) {
    throw createError("Invalid pagination values.");
  }

  const [logs, total] = await Promise.all([
    auditLogs()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit)
      .toArray(),

    auditLogs().countDocuments(filter),
  ]);

  // Resolve Admin identities without exposing full user documents.
  const adminObjectIds = logs
    .map((log) => log.adminId)
    .filter(
      (id) => /^[a-fA-F0-9]{24}$/.test(String(id))
    )
    .map((id) => new ObjectId(String(id)));

  const uniqueAdminIds = [
    ...new Map(
      adminObjectIds.map((id) => [
        id.toString(),
        id,
      ])
    ).values(),
  ];

  const adminUsers = uniqueAdminIds.length
    ? await users()
        .find(
          { _id: { $in: uniqueAdminIds } },
          {
            projection: {
              _id: 1,
              name: 1,
              email: 1,
            },
          }
        )
        .toArray()
    : [];

  const adminMap = new Map(
    adminUsers.map((admin) => [
      admin._id.toString(),
      admin,
    ])
  );

  return {
    auditLogs: logs.map((log) => {
      const admin = log.adminId
        ? adminMap.get(String(log.adminId)) || null
        : null;

      return createAuditLogView(log, admin);
    }),

    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};