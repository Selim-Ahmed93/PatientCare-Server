import { ObjectId } from "mongodb";

import { getDatabase, getMongoClient } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";
import { USER_ROLES, ACCOUNT_STATUS } from "../constants/roles.js";

import {
  createVerificationDocumentViewUrl,
} from "./verification-storage.service.js";

const db = () => getDatabase();

const doctorProfiles = () =>
  db().collection(COLLECTIONS.DOCTOR_PROFILES);

const users = () => db().collection("user");

const auditLogs = () =>
  db().collection(COLLECTIONS.ADMIN_AUDIT_LOGS);

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const validatePagination = ({ page, limit, maxLimit }) => {
  const safePage = Number(page);
  const parsedLimit = Number(limit);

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

const validateDoctorActionReason = (action, reason) => {
  if (action === "REJECT") {
    if (typeof reason !== "string") {
      throw createError("A rejection reason is required.", 400);
    }

    const normalizedReason = reason.trim();

    if (normalizedReason.length < 3 || normalizedReason.length > 500) {
      throw createError(
        "Rejection reason must be between 3 and 500 characters.",
        400
      );
    }

    return normalizedReason;
  }

  if (action === "SUSPEND") {
    if (reason === undefined || reason === null) {
      return null;
    }

    if (typeof reason !== "string") {
      throw createError("Suspension reason must be a string.", 400);
    }

    const normalizedReason = reason.trim();

    if (normalizedReason.length > 500) {
      throw createError(
        "Suspension reason cannot exceed 500 characters.",
        400
      );
    }

    return normalizedReason || null;
  }

  return null;
};
const validateDoctorId = (doctorId) => {
  if (!ObjectId.isValid(doctorId)) {
    throw createError("Invalid doctor ID.", 400);
  }

  return new ObjectId(doctorId);
};

const HEX_OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

// doctorProfiles.userId is stored as a hex string, while BetterAuth
// stores user._id as an ObjectId. Support legacy stored IDs too.
const buildUserLookupFilter = (profileUserId) => {
  if (profileUserId instanceof ObjectId) {
    return {
      _id: {
        $in: [profileUserId, profileUserId.toHexString()],
      },
    };
  }

  if (
    typeof profileUserId === "string" &&
    HEX_OBJECT_ID_PATTERN.test(profileUserId)
  ) {
    return {
      _id: {
        $in: [
          ...new Set([
            new ObjectId(profileUserId),
            profileUserId,
            profileUserId.toLowerCase(),
          ]),
        ],
      },
    };
  }

  if (typeof profileUserId === "string" && profileUserId.length > 0) {
    return { _id: profileUserId };
  }

  return null;
};

const createAuditLog = ({
  adminId,
  action,
  doctorId,
  before,
  after,
  reason,
}) => ({
  adminId,
  action,
  targetType: "DOCTOR_PROFILE",
  targetId: doctorId,
  before,
  after,
  reason: reason || null,
  createdAt: new Date(),
});

const getAuditTargetIds = (id) => {
  if (id === null || id === undefined) {
    return [];
  }

  const ids = [id];

  if (typeof id.toString === "function") {
    const stringId = id.toString();

    if (stringId !== id) {
      ids.push(stringId);
    }
  }

  return [...new Set(ids)];
};

// Legacy doctor suspensions were recorded only in profile suspension fields
// and the doctor audit log. Require both to match and reject when audit
// history shows a later independent user status suspension.
const hasVerifiedLegacyDoctorSuspension = async ({
  profile,
  user,
  session,
}) => {
  if (
    profile.accountStatus !== ACCOUNT_STATUS.SUSPENDED ||
    profile.verificationStatus !== "APPROVED" ||
    profile.userStatusSuspended === true ||
    profile.doctorStatusSuspended === true ||
    profile.suspendedBy === null ||
    profile.suspendedBy === undefined ||
    profile.suspendedBy === "" ||
    !(profile.suspendedAt instanceof Date) ||
    Number.isNaN(profile.suspendedAt.getTime())
  ) {
    return false;
  }

  const latestDoctorAudit = await auditLogs().findOne(
    {
      targetType: "DOCTOR_PROFILE",
      targetId: profile._id,
      action: {
        $in: ["DOCTOR_SUSPENDED", "DOCTOR_REACTIVATED"],
      },
    },
    {
      session,
      sort: { createdAt: -1, _id: -1 },
      projection: {
        action: 1,
        adminId: 1,
        createdAt: 1,
      },
    }
  );

  if (
    !latestDoctorAudit ||
    latestDoctorAudit.action !== "DOCTOR_SUSPENDED" ||
    latestDoctorAudit.adminId === null ||
    latestDoctorAudit.adminId === undefined ||
    String(latestDoctorAudit.adminId) !==
      String(profile.suspendedBy) ||
    !(latestDoctorAudit.createdAt instanceof Date) ||
    Number.isNaN(latestDoctorAudit.createdAt.getTime())
  ) {
    return false;
  }

  const latestUserAudit = await auditLogs().findOne(
    {
      targetType: "USER",
      targetId: {
        $in: getAuditTargetIds(user._id),
      },
      action: "USER_STATUS_UPDATED",
    },
    {
      session,
      sort: { createdAt: -1, _id: -1 },
      projection: {
        createdAt: 1,
        after: 1,
      },
    }
  );

  if (!latestUserAudit) {
    return false;
  }

  if (
    !(latestUserAudit.createdAt instanceof Date) ||
    Number.isNaN(latestUserAudit.createdAt.getTime())
  ) {
    return false;
  }

  if (
    latestUserAudit.createdAt.getTime() >
    latestDoctorAudit.createdAt.getTime()
  ) {
    return false;
  }

  return latestUserAudit.after?.status === ACCOUNT_STATUS.ACTIVE;
};


export const getPendingDoctorApplications = async ({
  page = 1,
  limit = 10,
} = {}) => {
  const { safePage, safeLimit } = validatePagination({
    page,
    limit,
    defaultPage: 1,
    defaultLimit: 10,
    maxLimit: 50,
  });

  const filter = {
    verificationStatus: "PENDING",
  };

  const [applications, total] = await Promise.all([
    doctorProfiles()
      .find(filter, {
        projection: {
          userId: 1,
          professionalTitle: 1,
          specialization: 1,
          departmentId: 1,
          qualifications: 1,
          experienceYears: 1,
          clinicName: 1,
          location: 1,
          verificationStatus: 1,
          accountStatus: 1,
          createdAt: 1,
          verificationDocuments: 1,
        },
      })
      .sort({ createdAt: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .toArray(),

    doctorProfiles().countDocuments(filter),
  ]);

  return {
    applications: applications.map((application) => ({
      ...application,
      verificationDocumentCount:
        application.verificationDocuments?.length || 0,
      verificationDocuments: undefined,
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};


export const getDoctorVerificationDetails = async (doctorId) => {
  const _id = validateDoctorId(doctorId);

  const profile = await doctorProfiles().findOne({ _id });

  if (!profile) {
    throw createError("Doctor application not found.", 404);
  }

  const userFilter = buildUserLookupFilter(profile.userId);
  const user = userFilter
    ? await users().findOne(userFilter, {
        projection: {
          _id: 1,
          name: 1,
          email: 1,
          role: 1,
          status: 1,
        },
      })
    : null;

  if (!user) {
    throw createError("Associated user account not found.", 404);
  }

  const department = await db()
    .collection(COLLECTIONS.DEPARTMENTS)
    .findOne(
      { _id: profile.departmentId },
      { projection: { name: 1, slug: 1 } }
    );

  const documents = await Promise.all(
    (profile.verificationDocuments || []).map(async (document) => ({
      documentType: document.documentType,
      uploadedAt: document.uploadedAt,
      viewUrl: await createVerificationDocumentViewUrl(
        document.documentUrl
      ),
    }))
  );

  return {
    profile: {
      ...profile,
      verificationDocuments: documents,
    },
    user,
    department,
  };
};

const updateDoctorStatus = async ({
  doctorId,
  adminId,
  action,
  reason,
}) => {
  const normalizedReason = validateDoctorActionReason(action, reason);
  const _id = validateDoctorId(doctorId);
  const client = getMongoClient();
  const session = client.startSession();

  let result;

  try {
    await session.withTransaction(async () => {
      const profile = await doctorProfiles().findOne(
        { _id },
        { session }
      );

      if (!profile) {
        throw createError("Doctor application not found.", 404);
      }

      const userFilter = buildUserLookupFilter(profile.userId);
      const user = userFilter
        ? await users().findOne(userFilter, { session })
        : null;

      if (!user) {
        throw createError("Associated user account not found.", 404);
      }

      const now = new Date();

      let profileUpdate;
      let userUpdate;
      let expectedVerificationStatus;
      let expectedAccountStatus;
      let nextVerificationStatus = profile.verificationStatus;
      let nextAccountStatus = profile.accountStatus;
      let nextRole = user.role;
      let nextUserStatus = user.status;

      switch (action) {
        case "APPROVE": {
          if (
            profile.verificationStatus !== "PENDING" ||
            profile.accountStatus !== ACCOUNT_STATUS.ACTIVE
          ) {
            throw createError(
              "Only active pending applications can be approved.",
              409
            );
          }

          expectedVerificationStatus = "PENDING";
          expectedAccountStatus = ACCOUNT_STATUS.ACTIVE;

          nextVerificationStatus = "APPROVED";
          nextRole = USER_ROLES.OPERATOR;
          nextUserStatus = ACCOUNT_STATUS.ACTIVE;

          profileUpdate = {
            verificationStatus: "APPROVED",
            isVerified: true,
            reviewedBy: adminId,
            reviewedAt: now,
            updatedAt: now,
          };

          userUpdate = {
            role: USER_ROLES.OPERATOR,
            status: ACCOUNT_STATUS.ACTIVE,
            updatedAt: now,
          };

          break;
        }

        case "REJECT": {
          if (profile.verificationStatus !== "PENDING") {
            throw createError(
              "Only pending applications can be rejected.",
              409
            );
          }

          expectedVerificationStatus = "PENDING";
          expectedAccountStatus = profile.accountStatus;

          nextVerificationStatus = "REJECTED";

          profileUpdate = {
            verificationStatus: "REJECTED",
            isVerified: false,
            rejectionReason: normalizedReason,
            reviewedBy: adminId,
            reviewedAt: now,
            updatedAt: now,
          };

          userUpdate = {
            updatedAt: now,
          };

          break;
        }

        case "SUSPEND": {
          if (
            profile.verificationStatus !== "APPROVED" ||
            profile.accountStatus !== ACCOUNT_STATUS.ACTIVE
          ) {
            throw createError(
              "Only active approved doctors can be suspended.",
              409
            );
          }

          expectedVerificationStatus = "APPROVED";
          expectedAccountStatus = ACCOUNT_STATUS.ACTIVE;

          nextAccountStatus = ACCOUNT_STATUS.SUSPENDED;
          nextUserStatus = ACCOUNT_STATUS.SUSPENDED;

          profileUpdate = {
            accountStatus: ACCOUNT_STATUS.SUSPENDED,
            suspensionReason: normalizedReason,
            suspendedBy: adminId,
            suspendedAt: now,
            doctorStatusSuspended: true,
            userStatusSuspended: false,
            updatedAt: now,
          };

          userUpdate = {
            status: ACCOUNT_STATUS.SUSPENDED,
            updatedAt: now,
          };

          break;
        }
// Independent user suspension always blocks doctor reactivation.
// Only a suspension created by the doctor-specific flow, including
// audited legacy records, may reactivate its coupled user status.

        case "REACTIVATE": {
          if (
            profile.verificationStatus !== "APPROVED" ||
            profile.accountStatus !== ACCOUNT_STATUS.SUSPENDED
          ) {
            throw createError(
              "Only suspended approved doctors can be reactivated.",
              409
            );
          }

          let canReactivateCoupledSuspension =
            profile.doctorStatusSuspended === true;

          if (
            profile.userStatusSuspended !== true &&
            user.status !== ACCOUNT_STATUS.ACTIVE &&
            !canReactivateCoupledSuspension
          ) {
            canReactivateCoupledSuspension =
              await hasVerifiedLegacyDoctorSuspension({
                profile,
                user,
                session,
              });
          }

          if (
            profile.userStatusSuspended === true ||
            (user.status !== ACCOUNT_STATUS.ACTIVE &&
              !canReactivateCoupledSuspension)
          ) {
            throw createError(
              "Cannot reactivate doctor while the associated user account is suspended.",
              409
            );
          }

          expectedVerificationStatus = "APPROVED";
          expectedAccountStatus = ACCOUNT_STATUS.SUSPENDED;

          nextAccountStatus = ACCOUNT_STATUS.ACTIVE;
          nextUserStatus = ACCOUNT_STATUS.ACTIVE;

          profileUpdate = {
            accountStatus: ACCOUNT_STATUS.ACTIVE,
            suspensionReason: null,
            reactivatedBy: adminId,
            reactivatedAt: now,
            doctorStatusSuspended: false,
            userStatusSuspended: false,
            updatedAt: now,
          };

          userUpdate = {
            status: ACCOUNT_STATUS.ACTIVE,
            updatedAt: now,
          };

          break;
        }

        default:
          throw createError("Invalid doctor action.", 400);
      }

      const profileResult = await doctorProfiles().updateOne(
        {
          _id,
          verificationStatus: expectedVerificationStatus,
          accountStatus: expectedAccountStatus,
        },
        {
          $set: profileUpdate,
        },
        { session }
      );

      if (profileResult.modifiedCount !== 1) {
        throw createError(
          "Doctor profile was changed by another operation.",
          409
        );
      }

      const userResult = await users().updateOne(
        userFilter,
        {
          $set: userUpdate,
        },
        { session }
      );

      if (userResult.matchedCount !== 1) {
        throw createError(
          "Could not update the associated user account.",
          409
        );
      }

      const auditActions = {
        APPROVE: "DOCTOR_APPROVED",
        REJECT: "DOCTOR_REJECTED",
        SUSPEND: "DOCTOR_SUSPENDED",
        REACTIVATE: "DOCTOR_REACTIVATED",
      };

      const auditLog = createAuditLog({
        adminId,
        action: auditActions[action],
        doctorId: _id,
        before: {
          verificationStatus: profile.verificationStatus,
          accountStatus: profile.accountStatus,
          role: user.role,
          userStatus: user.status,
        },
        after: {
          verificationStatus: nextVerificationStatus,
          accountStatus: nextAccountStatus,
          role: nextRole,
          userStatus: nextUserStatus,
        },
        reason: normalizedReason,
      });

      await auditLogs().insertOne(auditLog, { session });

      result = {
        doctorId: _id,
        action,
        verificationStatus: nextVerificationStatus,
        accountStatus: nextAccountStatus,
        role: nextRole,
        userStatus: nextUserStatus,
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
};

export const approveDoctor = (doctorId, adminId) =>
  updateDoctorStatus({
    doctorId,
    adminId,
    action: "APPROVE",
  });

export const rejectDoctor = (doctorId, adminId, reason) =>
  updateDoctorStatus({
    doctorId,
    adminId,
    action: "REJECT",
    reason,
  });

export const suspendDoctor = (doctorId, adminId, reason) =>
  updateDoctorStatus({
    doctorId,
    adminId,
    action: "SUSPEND",
    reason,
  });

export const reactivateDoctor = (doctorId, adminId) =>
  updateDoctorStatus({
    doctorId,
    adminId,
    action: "REACTIVATE",
  });