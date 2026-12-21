import {
  getPendingDoctorApplications,
  getDoctorVerificationDetails,
  approveDoctor,
  rejectDoctor,
  suspendDoctor,
  reactivateDoctor,
} from "../services/admin-doctor-verification.service.js";

const handleError = (error, next) => {
  if (error.statusCode) {
    return error;
  }

  return next(error);
};

export const getPendingDoctors = async (req, res, next) => {
  try {
    const result = await getPendingDoctorApplications({
      page: req.query.page,
      limit: req.query.limit,
    });

    return res.status(200).json({
      success: true,
      message: "Pending doctor applications retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return handleError(error, next);
  }
};

export const getDoctorDetails = async (req, res, next) => {
  try {
    const result = await getDoctorVerificationDetails(
      req.params.doctorId
    );

    return res.status(200).json({
      success: true,
      message: "Doctor verification details retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return handleError(error, next);
  }
};

export const approveDoctorApplication = async (req, res, next) => {
  try {
    const result = await approveDoctor(
      req.params.doctorId,
      req.auth.user.id
    );

    return res.status(200).json({
      success: true,
      message: "Doctor approved successfully.",
      data: result,
    });
  } catch (error) {
    return handleError(error, next);
  }
};

export const rejectDoctorApplication = async (req, res, next) => {
  try {
    const result = await rejectDoctor(
      req.params.doctorId,
      req.auth.user.id,
      req.body?.reason
    );

    return res.status(200).json({
      success: true,
      message: "Doctor application rejected successfully.",
      data: result,
    });
  } catch (error) {
    return handleError(error, next);
  }
};

export const suspendDoctorAccount = async (req, res, next) => {
  try {
    const result = await suspendDoctor(
      req.params.doctorId,
      req.auth.user.id,
      req.body?.reason
    );

    return res.status(200).json({
      success: true,
      message: "Doctor suspended successfully.",
      data: result,
    });
  } catch (error) {
    return handleError(error, next);
  }
};

export const reactivateDoctorAccount = async (req, res, next) => {
  try {
    const result = await reactivateDoctor(
      req.params.doctorId,
      req.auth.user.id
    );

    return res.status(200).json({
      success: true,
      message: "Doctor reactivated successfully.",
      data: result,
    });
  } catch (error) {
    return handleError(error, next);
  }
};