import {
  getPublicDoctorById,
} from "../services/public-doctor.service.js";

export const getPublicDoctorDetails = async (req, res, next) => {
  try {
    const { doctorId } = req.params;

    const doctor = await getPublicDoctorById(doctorId);

    return res.status(200).json({
      success: true,
      message: "Doctor details retrieved successfully.",
      data: doctor,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};
