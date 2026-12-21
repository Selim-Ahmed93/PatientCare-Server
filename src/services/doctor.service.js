import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";

const getDoctorCollection = () => {
  return getDatabase().collection(COLLECTIONS.DOCTOR_PROFILES);
};

const getDepartmentCollection = () => {
  return getDatabase().collection(COLLECTIONS.DEPARTMENTS);
};

export const getDoctorProfileByUserId = async (userId) => {
  return getDoctorCollection().findOne({ userId });
};

const ensureActiveDepartment = async (departmentId) => {
  const department = await getDepartmentCollection().findOne({
    _id: departmentId,
    isActive: true,
  });

  if (!department) {
    const error = new Error(
      "Department not found or currently inactive."
    );

    error.code = "DEPARTMENT_NOT_AVAILABLE";

    throw error;
  }
};

export const createDoctorProfile = async (userId, profileData) => {
  await ensureActiveDepartment(profileData.departmentId);

  const now = new Date();

  const doctorProfile = {
    userId,

    ...profileData,

    verificationDocuments: [],

    verificationStatus: "PENDING",
    accountStatus: "ACTIVE",

    isVerified: false,

    averageRating: 0,
    totalRatings: 0,

    createdAt: now,
    updatedAt: now,
  };

  const result = await getDoctorCollection().insertOne(
    doctorProfile
  );

  return getDoctorCollection().findOne({
    _id: result.insertedId,
  });
};

export const updateDoctorProfile = async (userId, updates) => {
  if (updates.departmentId) {
    await ensureActiveDepartment(updates.departmentId);
  }

  await getDoctorCollection().updateOne(
    { userId },
    {
      $set: {
        ...updates,
        updatedAt: new Date(),
      },
    }
  );

  return getDoctorProfileByUserId(userId);
};