import { ObjectId } from "mongodb";

import { getDatabase, getMongoClient } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";
import { USER_ROLES, ACCOUNT_STATUS } from "../constants/roles.js";

const db = () => getDatabase();

const users = () => db().collection("user");

const doctorProfiles = () =>
  db().collection(COLLECTIONS.DOCTOR_PROFILES);

const auditLogs = () =>
  db().collection(COLLECTIONS.ADMIN_AUDIT_LOGS);

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};
const validatePagination = ({
  page,
  limit,
  defaultPage = 1,
  defaultLimit = 20,
  maxLimit = 100,
} = {}) => {
  const safePage = Number(page ?? defaultPage);
  const parsedLimit = Number(limit ?? defaultLimit);

  if (!Number.isSafeInteger(safePage) || safePage < 1) {
    throw createError("Page must be a positive integer.", 400);
  }

  if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1) {
    throw createError("Limit must be a positive integer.", 400);
  }

  return {
    safePage,
    safeLimit: Math.min(maxLimit, parsedLimit),
  };
};


const validateId = (id) => {
  if (!ObjectId.isValid(id)) {
    throw createError("Invalid user ID.", 400);
  }

  return new ObjectId(id);
};

const HEX_OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

// doctorProfiles.userId is stored as a hex string, while BetterAuth
// stores user._id as an ObjectId. Support legacy stored IDs too.
const buildDoctorProfileUserFilter = (userId) => {
  if (userId instanceof ObjectId) {
    return {
      userId: {
        $in: [
          userId,
          userId.toHexString(),
          userId.toHexString().toUpperCase(),
        ],
      },
    };
  }

  if (
    typeof userId === "string" &&
    HEX_OBJECT_ID_PATTERN.test(userId)
  ) {
    return {
      userId: {
        $in: [
          ...new Set([
            new ObjectId(userId),
            userId,
            userId.toLowerCase(),
          ]),
        ],
      },
    };
  }

  return { userId };
};

const userProjection = {
  _id: 1,
  name: 1,
  email: 1,
  image: 1,
  role: 1,
  status: 1,
  phone: 1,
  bio: 1,
  createdAt: 1,
  updatedAt: 1,
};

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const createUserView = (user) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  image: user.image || null,
  role: user.role,
  status: user.status,
  phone: user.phone || null,
  bio: user.bio || null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

export const getAdminUsers = async ({
  page = 1,
  limit = 20,
  role,
  status,
  search,
} = {}) => {
  const { safePage, safeLimit } = validatePagination({
    page,
    limit,
    defaultPage: 1,
    defaultLimit: 20,
    maxLimit: 100,
  });

  const skip = (safePage - 1) * safeLimit;

  if (!Number.isSafeInteger(skip)) {
    throw createError("Page number is too large.", 400);
  }

  const filter = {};

  if (role) {
    if (!Object.values(USER_ROLES).includes(role)) {
      throw createError("Invalid user role.");
    }

    filter.role = role;
  }

  if (status) {
    if (!Object.values(ACCOUNT_STATUS).includes(status)) {
      throw createError("Invalid account status.");
    }

    filter.status = status;
  }

  if (search) {
    const safeSearch = String(search).trim().slice(0, 100);

    if (safeSearch) {
      const regex = new RegExp(escapeRegex(safeSearch), "i");

      filter.$or = [
        { name: regex },
        { email: regex },
      ];
    }
  }

  const [userList, total] = await Promise.all([
    users()
      .find(filter, { projection: userProjection })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit)
      .toArray(),

    users().countDocuments(filter),
  ]);

  return {
    users: userList.map(createUserView),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};

export const getAdminUserDetails = async (userId) => {
  const _id = validateId(userId);

  const user = await users().findOne(
    { _id },
    { projection: userProjection }
  );

  if (!user) {
    throw createError("User not found.", 404);
  }

  const doctorProfile = await doctorProfiles().findOne(
    buildDoctorProfileUserFilter(_id),
    {
      projection: {
        verificationStatus: 1,
        accountStatus: 1,
        professionalTitle: 1,
        specialization: 1,
        departmentId: 1,
        createdAt: 1,
      },
    }
  );

  return {
    user: createUserView(user),
    doctorProfile,
  };
};

const validateActor = (adminId, targetId) => {
  const actorId = validateId(adminId);

  if (actorId.equals(targetId)) {
    throw createError(
      "You cannot modify your own account through this endpoint.",
      403
    );
  }

  return actorId;
};

const ensureAnotherActiveAdminExists = async (session) => {
  const activeAdminCount = await users().countDocuments(
    {
      role: USER_ROLES.ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    { session }
  );

  if (activeAdminCount <= 1) {
    throw createError(
      "The last active administrator cannot be demoted or suspended.",
      409
    );
  }
};

const updateUserField = async ({
  userId,
  adminId,
  field,
  value,
  allowedValues,
  action,
  reason,
}) => {
  const targetId = validateId(userId);
  const actorId = validateActor(adminId, targetId);

  if (!allowedValues.includes(value)) {
    throw createError(`Invalid ${field} value.`);
  }

  if (reason !== undefined && (
    typeof reason !== "string" || reason.trim().length > 500
  )) {
    throw createError("Reason must be a string of at most 500 characters.");
  }

  const client = getMongoClient();
  const session = client.startSession();

  let result;

  try {
    await session.withTransaction(async () => {
      const user = await users().findOne(
        { _id: targetId },
        { session }
      );

      if (!user) {
        throw createError("User not found.", 404);
      }

      const previousValue = user[field];

      if (previousValue === value) {
        throw createError(
          `User already has this ${field}.`,
          409
        );
      }

      if (
        user.role === USER_ROLES.ADMIN &&
        user.status === ACCOUNT_STATUS.ACTIVE &&
        (
          (field === "role" && value !== USER_ROLES.ADMIN) ||
          (field === "status" && value !== ACCOUNT_STATUS.ACTIVE)
        )
      ) {
        await ensureAnotherActiveAdminExists(session);
      }

      if (field === "role" && value === USER_ROLES.OPERATOR) {
        const approvedProfile = await doctorProfiles().findOne(
          {
            ...buildDoctorProfileUserFilter(targetId),
            verificationStatus: "APPROVED",
            accountStatus: ACCOUNT_STATUS.ACTIVE,
          },
          { session, projection: { _id: 1 } }
        );

        if (!approvedProfile) {
          throw createError(
            "Only users with an approved and active doctor profile can become operators.",
            409
          );
        }
      }

      const now = new Date();

      const updateResult = await users().updateOne(
        { _id: targetId, [field]: previousValue },
        {
          $set: {
            [field]: value,
            updatedAt: now,
          },
        },
        { session }
      );

      if (updateResult.modifiedCount !== 1) {
        throw createError(
          "User was modified by another request. Please retry.",
          409
        );
      }

      // Keep doctor account status synchronized with user status.
      if (field === "status") {
        const profile = await doctorProfiles().findOne(
          buildDoctorProfileUserFilter(targetId),
          {
            session,
            projection: {
              _id: 1,
              accountStatus: 1,
              verificationStatus: 1,
              userStatusSuspended: 1,
              doctorStatusSuspended: 1,
            },
          }
        );

        if (profile) {
          if (value === ACCOUNT_STATUS.SUSPENDED) {
            if (
              profile.accountStatus !== ACCOUNT_STATUS.SUSPENDED ||
              profile.userStatusSuspended !== true
            ) {
              const profileUpdate = await doctorProfiles().updateOne(
                {
                  _id: profile._id,
                  accountStatus: profile.accountStatus,
                },
                {
                  $set: {
                    accountStatus: ACCOUNT_STATUS.SUSPENDED,
                    userStatusSuspended: true,
                    updatedAt: now,
                  },
                },
                { session }
              );

              if (profileUpdate.modifiedCount !== 1) {
                throw createError(
                  "Doctor profile was modified by another request. Please retry.",
                  409
                );
              }
            }
          } else if (
            value === ACCOUNT_STATUS.ACTIVE &&
            profile.userStatusSuspended === true
          ) {
            const nextAccountStatus =
              profile.verificationStatus === "APPROVED" &&
              profile.doctorStatusSuspended !== true
                ? ACCOUNT_STATUS.ACTIVE
                : ACCOUNT_STATUS.SUSPENDED;

            const profileUpdate = await doctorProfiles().updateOne(
              {
                _id: profile._id,
                userStatusSuspended: true,
              },
              {
                $set: {
                  accountStatus: nextAccountStatus,
                  userStatusSuspended: false,
                  updatedAt: now,
                },
              },
              { session }
            );

            if (profileUpdate.modifiedCount !== 1) {
              throw createError(
                "Doctor profile was modified by another request. Please retry.",
                409
              );
            }
          }
        }
      }

      await auditLogs().insertOne(
        {
          adminId: actorId,
          action,
          targetType: "USER",
          targetId,
          before: { [field]: previousValue },
          after: { [field]: value },
          reason: reason?.trim() || null,
          createdAt: now,
        },
        { session }
      );

      result = {
        userId: targetId.toString(),
        [field]: value,
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
};

export const updateAdminUserRole = async ({
  userId,
  adminId,
  role,
  reason,
}) =>
  updateUserField({
    userId,
    adminId,
    field: "role",
    value: role,
    allowedValues: Object.values(USER_ROLES),
    action: "USER_ROLE_UPDATED",
    reason,
  });

export const updateAdminUserStatus = async ({
  userId,
  adminId,
  status,
  reason,
}) =>
  updateUserField({
    userId,
    adminId,
    field: "status",
    value: status,
    allowedValues: Object.values(ACCOUNT_STATUS),
    action: "USER_STATUS_UPDATED",
    reason,
  });