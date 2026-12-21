import { getDatabase } from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";

const getDoctorCollection = () => {
  return getDatabase().collection(COLLECTIONS.DOCTOR_PROFILES);
};

// Save document metadata in doctor's profile.
export const addVerificationDocument = async (
  userId,
  document
) => {
  const result = await getDoctorCollection().updateOne(
    {
      userId,
      verificationStatus: "PENDING",
      accountStatus: "ACTIVE",
    },
    {
      $push: {
        verificationDocuments: document,
      },
      $set: {
        updatedAt: new Date(),
      },
    }
  );

  return result.matchedCount === 1;
};

// Return verification status without exposing private S3 references.
export const getVerificationStatus = async (userId) => {
  const profile = await getDoctorCollection().findOne(
    { userId },
    {
      projection: {
        verificationStatus: 1,
        accountStatus: 1,
        isVerified: 1,
        verificationDocuments: 1,
      },
    }
  );

  if (!profile) {
    return null;
  }

  const documents = (
    profile.verificationDocuments || []
  ).map((document) => ({
    documentType: document.documentType,
    uploadedAt: document.uploadedAt,
  }));

  return {
    verificationStatus: profile.verificationStatus,
    accountStatus: profile.accountStatus,
    isVerified: profile.isVerified,
    totalDocuments: documents.length,
    documents,
  };
};