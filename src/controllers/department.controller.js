import { ObjectId } from "mongodb";

import {
  getActiveDepartments,
  getActiveDepartmentById,
  createDepartment,
  updateDepartment,
  deactivateDepartment,
} from "../services/department.service.js";

const sendError = (res, status, message) => {
  return res.status(status).json({
    success: false,
    message,
  });
};

const isValidId = (id) => ObjectId.isValid(id);

const slugify = (value) => {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
};

const validateDepartmentBody = (body, isUpdate = false) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid department data." };
  }

  const allowedFields = isUpdate
    ? ["name", "slug", "description", "icon", "isActive"]
    : ["name", "slug", "description", "icon"];

  const invalidFields = Object.keys(body).filter(
    (field) => !allowedFields.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported fields: ${invalidFields.join(", ")}`,
    };
  }

  if (Object.keys(body).length === 0) {
    return { error: "At least one field is required." };
  }

  const data = {};

  if (Object.hasOwn(body, "name")) {
    if (typeof body.name !== "string") {
      return { error: "Department name must be a string." };
    }

    const name = body.name.trim();

    if (name.length < 2 || name.length > 100) {
      return {
        error: "Department name must be between 2 and 100 characters.",
      };
    }

    data.name = name;
  } else if (!isUpdate) {
    return { error: "Department name is required." };
  }

  if (Object.hasOwn(body, "slug")) {
    if (typeof body.slug !== "string") {
      return { error: "Department slug must be a string." };
    }

    data.slug = body.slug.trim().toLowerCase();
  } else if (!isUpdate) {
    data.slug = slugify(data.name);
  }

  if (data.slug !== undefined) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug)) {
      return { error: "Please provide a valid department slug." };
    }
  }

  if (Object.hasOwn(body, "description")) {
    if (typeof body.description !== "string") {
      return { error: "Description must be a string." };
    }

    const description = body.description.trim();

    if (description.length > 1000) {
      return { error: "Description cannot exceed 1000 characters." };
    }

    data.description = description;
  }

  if (Object.hasOwn(body, "icon")) {
    if (typeof body.icon !== "string") {
      return { error: "Icon must be a string." };
    }

    data.icon = body.icon.trim();
  }

  if (Object.hasOwn(body, "isActive")) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be a boolean." };
    }

    data.isActive = body.isActive;
  }

  return { data };
};

// GET /api/v1/departments
export const listDepartments = async (req, res, next) => {
  try {
    const departments = await getActiveDepartments();

    return res.status(200).json({
      success: true,
      message: "Departments retrieved successfully.",
      data: departments,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/departments/:departmentId
export const getDepartment = async (req, res, next) => {
  try {
    const { departmentId } = req.params;

    if (!isValidId(departmentId)) {
      return sendError(res, 400, "Invalid department ID.");
    }

    const department = await getActiveDepartmentById(departmentId);

    if (!department) {
      return sendError(res, 404, "Department not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Department retrieved successfully.",
      data: department,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/departments
export const addDepartment = async (req, res, next) => {
  try {
    const validation = validateDepartmentBody(req.body);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const department = await createDepartment(validation.data);

    return res.status(201).json({
      success: true,
      message: "Department created successfully.",
      data: department,
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 409, "Department slug already exists.");
    }

    next(error);
  }
};

// PATCH /api/v1/departments/:departmentId
export const editDepartment = async (req, res, next) => {
  try {
    const { departmentId } = req.params;

    if (!isValidId(departmentId)) {
      return sendError(res, 400, "Invalid department ID.");
    }

    const validation = validateDepartmentBody(req.body, true);

    if (validation.error) {
      return sendError(res, 400, validation.error);
    }

    const department = await updateDepartment(
      departmentId,
      validation.data
    );

    if (!department) {
      return sendError(res, 404, "Department not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Department updated successfully.",
      data: department,
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 409, "Department slug already exists.");
    }

    next(error);
  }
};

// DELETE /api/v1/departments/:departmentId
export const removeDepartment = async (req, res, next) => {
  try {
    const { departmentId } = req.params;

    if (!isValidId(departmentId)) {
      return sendError(res, 400, "Invalid department ID.");
    }

    const department = await deactivateDepartment(departmentId);

    if (!department) {
      return sendError(res, 404, "Department not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Department deactivated successfully.",
      data: department,
    });
  } catch (error) {
    next(error);
  }
};