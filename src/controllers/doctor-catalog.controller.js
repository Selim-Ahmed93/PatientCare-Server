import {
  getDoctorCatalog,
} from "../services/doctor-catalog.service.js";

export const getPublicDoctorCatalog = async (req, res, next) => {
  try {
    const {
      departmentId,
      minFee,
      maxFee,
      city,
      state,
      country,
      search,
      sort,
      page,
      limit,
    } = req.query;

    const result = await getDoctorCatalog({
      departmentId,
      minFee,
      maxFee,
      city,
      state,
      country,
      search,
      sort,
      page: page === undefined ? 1 : Number(page),
      limit: limit === undefined ? 12 : Number(limit),
    });

    return res.status(200).json({
      success: true,
      message: "Doctors retrieved successfully.",
      data: result.doctors,
      pagination: result.pagination,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    next(error);
  }
};