import { ObjectId } from "mongodb";

import {
  createSlot,
  getMySlots,
  updateSlot,
  cancelSlot,
  getAvailableSlots,
  getDoctorAvailableSlots,
} from "../services/slot.service.js";

import { validateSlot } from "../validators/slot.validator.js";

const sendError = (res, status, message) => {
  return res.status(status).json({
    success: false,
    message,
  });
};

const handleServiceError = (error, res, next) => {
  // Known application errors.
  if (error.statusCode) {
    return sendError(
      res,
      error.statusCode,
      error.message
    );
  }

  // MongoDB duplicate key.
  if (error.code === 11000) {
    return sendError(
      res,
      409,
      "A conflicting slot already exists."
    );
  }

  // MongoDB transaction/write conflicts.
  if (
    error.code === 112 ||
    error.code === 244 ||
    error.code === 251 ||
    error.hasErrorLabel?.("TransientTransactionError") ||
    error.hasErrorLabel?.("UnknownTransactionCommitResult")
  ) {
    return sendError(
      res,
      409,
      "A concurrent database operation caused a conflict. Please retry."
    );
  }

  // MongoDB server unavailable.
  if (
    error.name === "MongoServerSelectionError" ||
    error.name === "MongoNetworkError" ||
    error.name === "MongoNetworkTimeoutError"
  ) {
    return sendError(
      res,
      503,
      "Database service is temporarily unavailable."
    );
  }

  // Pass unexpected errors to global error middleware.
  return next(error);
};

const validateFilters = (
  query,
  { allowDoctorId = false } = {}
) => {
  const allowedFields = [
    "date",
    "departmentId",
    "consultationMode",
    "page",
    "limit",
    ...(allowDoctorId ? ["doctorId"] : []),
  ];

  const invalidFields = Object.keys(query).filter(
    (field) => !allowedFields.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported filters: ${invalidFields.join(", ")}`,
    };
  }

  const filters = {};

  if (query.date !== undefined) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(query.date) ||
      Number.isNaN(Date.parse(`${query.date}T00:00:00Z`)) ||
      new Date(`${query.date}T00:00:00Z`)
        .toISOString()
        .slice(0, 10) !== query.date
    ) {
      return { error: "Invalid date. Use YYYY-MM-DD." };
    }

    filters.date = query.date;
  }

  if (query.doctorId !== undefined) {
    if (!ObjectId.isValid(query.doctorId)) {
      return { error: "Invalid doctor ID." };
    }

    filters.doctorId = new ObjectId(query.doctorId);
  }

  if (query.departmentId !== undefined) {
    if (!ObjectId.isValid(query.departmentId)) {
      return { error: "Invalid department ID." };
    }

    filters.departmentId = new ObjectId(
      query.departmentId
    );
  }

  if (query.consultationMode !== undefined) {
    if (
      !["ONLINE", "IN_PERSON"].includes(
        query.consultationMode
      )
    ) {
      return {
        error: "Invalid consultation mode.",
      };
    }

    filters.consultationMode =
      query.consultationMode;
  }

  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? 10);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  ) {
    return {
      error: "Page must be positive and limit must be between 1 and 50.",
    };
  }

  filters.page = page;
  filters.limit = limit;

  return { data: filters };
};

// GET /api/v1/slots/available
export const listAvailableSlots = async (
  req,
  res,
  next
) => {
  try {
    const validation = validateFilters(req.query, {
      allowDoctorId: true,
    });

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const { doctorId, ...filters } = validation.data;

    const result = await getAvailableSlots(
      filters,
      doctorId
    );

    return res.status(200).json({
      success: true,
      message: "Available slots retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// GET /api/v1/slots/doctor/:doctorId
export const listDoctorAvailableSlots = async (
  req,
  res,
  next
) => {
  try {
    const { doctorId } = req.params;

    if (!ObjectId.isValid(doctorId)) {
      return sendError(res, 400, "Invalid doctor ID.");
    }

    const validation = validateFilters(req.query);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const result = await getDoctorAvailableSlots(
      doctorId,
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Doctor's available slots retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// GET /api/v1/slots/me
export const listMySlots = async (req, res, next) => {
  try {
    const slots = await getMySlots(
      req.auth.user.id
    );

    return res.status(200).json({
      success: true,
      message: "Your slots retrieved successfully.",
      data: slots,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// POST /api/v1/slots
export const addSlot = async (req, res, next) => {
  try {
    const validation = validateSlot(req.body);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const slot = await createSlot(
      req.auth.user.id,
      validation.data
    );

    return res.status(201).json({
      success: true,
      message: "Availability slot created successfully.",
      data: slot,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// PATCH /api/v1/slots/:slotId
export const editSlot = async (req, res, next) => {
  try {
    const validation = validateSlot(req.body, true);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const slot = await updateSlot(
      req.auth.user.id,
      req.params.slotId,
      validation.data
    );

    return res.status(200).json({
      success: true,
      message: "Availability slot updated successfully.",
      data: slot,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};

// DELETE /api/v1/slots/:slotId
export const removeSlot = async (req, res, next) => {
  try {
    const slot = await cancelSlot(
      req.auth.user.id,
      req.params.slotId
    );

    return res.status(200).json({
      success: true,
      message: "Availability slot cancelled successfully.",
      data: slot,
    });
  } catch (error) {
    return handleServiceError(error, res, next);
  }
};