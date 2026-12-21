import {
  getDoctorProfileByUserId,
} from "../services/doctor.service.js";

import {
  addVerificationDocument,
  getVerificationStatus,
} from "../services/doctor-verification.service.js";

import {
  storeVerificationDocument,
  removeVerificationDocument,
} from "../services/verification-storage.service.js";

const sendError = (res, status, message) => {
  return res.status(status).json({
    success: false,
    message,
  });
};

// POST /api/v1/doctors/me/verification-documents
export const submitVerificationDocument = async (
  req,
  res,
  next
) => {
  let storedDocument = null;

  try {
    const userId = req.auth.user.id;

    const { file, documentType, detectedType } =
      req.verificationUpload;

    const profile = await getDoctorProfileByUserId(userId);

    if (!profile) {
      return sendError(
        res,
        404,
        "Doctor profile not found. Create your profile first."
      );
    }

    if (profile.accountStatus !== "ACTIVE") {
      return sendError(
        res,
        403,
        "Your doctor account is not active."
      );
    }

    if (profile.verificationStatus !== "PENDING") {
      return sendError(
        res,
        409,
        "Documents can only be submitted for pending applications."
      );
    }

    // Upload document to private S3 storage.
    storedDocument = await storeVerificationDocument({
      userId,
      file,
      detectedType,
    });

    const uploadedAt = new Date();

    const documentRecord = {
      documentType,
      documentUrl: storedDocument.documentUrl,
      uploadedAt,
    };

    const saved = await addVerificationDocument(
      userId,
      documentRecord
    );

    if (!saved) {
      await removeVerificationDocument(storedDocument);

      storedDocument = null;

      return sendError(
        res,
        409,
        "Verification application changed. Please refresh and try again."
      );
    }

    return res.status(201).json({
      success: true,
      message: "Verification document submitted successfully.",
      data: {
        documentType,
        uploadedAt,
        verificationStatus: "PENDING",
      },
    });
  } catch (error) {
    // If database persistence fails, remove the uploaded S3 object.
    if (storedDocument) {
      await removeVerificationDocument(storedDocument).catch(() => {
        console.error(
          "Verification document cleanup failed."
        );
      });
    }

    if (error.statusCode) {
      return sendError(
        res,
        error.statusCode,
        error.message
      );
    }

    return next(error);
  }
};

// GET /api/v1/doctors/me/verification-status
export const getMyVerificationStatus = async (
  req,
  res,
  next
) => {
  try {
    const userId = req.auth.user.id;

    const status = await getVerificationStatus(userId);

    if (!status) {
      return sendError(
        res,
        404,
        "Doctor profile not found."
      );
    }

    return res.status(200).json({
      success: true,
      message: "Verification status retrieved successfully.",
      data: status,
    });
  } catch (error) {
    return next(error);
  }
};