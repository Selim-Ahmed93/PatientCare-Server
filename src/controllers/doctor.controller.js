import {
  getDoctorProfileByUserId,
  createDoctorProfile,
  updateDoctorProfile,
} from "../services/doctor.service.js";

import { validateDoctorProfile } from "../validators/doctor.validator.js";

const sendError = (res, status, message) => {
  return res.status(status).json({
    success: false,
    message,
  });
};

// GET /api/v1/doctors/me
export const getMyDoctorProfile = async (req, res, next) => {
  try {
    const userId = req.auth.user.id;

    const profile = await getDoctorProfileByUserId(userId);

    if (!profile) {
      return sendError(res, 404, "Doctor profile not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Doctor profile retrieved successfully.",
      data: profile,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/doctors/me
export const createMyDoctorProfile = async (req, res, next) => {
  try {
    const userId = req.auth.user.id;

    const existingProfile = await getDoctorProfileByUserId(userId);

    if (existingProfile) {
      return sendError(res, 409, "Doctor profile already exists.");
    }

    const validation = validateDoctorProfile(req.body);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const profile = await createDoctorProfile(
      userId,
      validation.data
    );

    return res.status(201).json({
      success: true,
      message: "Doctor application created successfully.",
      data: profile,
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 409, "Doctor profile already exists.");
    }

    if (error.code === "DEPARTMENT_NOT_AVAILABLE") {
      return sendError(res, 400, error.message);
    }

    next(error);
  }
};

// PATCH /api/v1/doctors/me
export const updateMyDoctorProfile = async (req, res, next) => {
  try {
    const userId = req.auth.user.id;

    const existingProfile = await getDoctorProfileByUserId(userId);

    if (!existingProfile) {
      return sendError(res, 404, "Doctor profile not found.");
    }

    const validation = validateDoctorProfile(req.body, true);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const profile = await updateDoctorProfile(
      userId,
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Doctor profile updated successfully.",
      data: profile,
    });
  } catch (error) {
    if (error.code === "DEPARTMENT_NOT_AVAILABLE") {
      return sendError(res, 400, error.message);
    }

    next(error);
  }
};