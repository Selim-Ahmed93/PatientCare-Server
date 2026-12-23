const APPOINTMENT_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
];

const hasOwn = (object, key) =>
  Object.prototype.hasOwnProperty.call(object, key);

const isValidObjectId = (value) =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

const validatePagination = (query) => {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 10 : Number(query.limit);

  if (!Number.isInteger(page) || page < 1) {
    return { error: "Page must be a positive integer." };
  }

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    return {
      error: "Limit must be between 1 and 100.",
    };
  }

  return { page, limit };
};

// Create appointment
export const validateCreateAppointment = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid appointment data." };
  }

  const allowedFields = ["slotId"];

  const requestedFields = Object.keys(body);

  if (requestedFields.length === 0) {
    return { error: "Slot ID is required." };
  }

  const invalidFields = requestedFields.filter(
    (field) => !allowedFields.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported fields: ${invalidFields.join(", ")}`,
    };
  }

  if (!isValidObjectId(body.slotId)) {
    return { error: "Invalid slot ID." };
  }

  return {
    data: {
      slotId: body.slotId,
    },
  };
};

// Cancel appointment
export const validateCancellation = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid cancellation data." };
  }

  const allowedFields = ["cancellationReason"];

  const requestedFields = Object.keys(body);

  const invalidFields = requestedFields.filter(
    (field) => !allowedFields.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported fields: ${invalidFields.join(", ")}`,
    };
  }

  const data = {};

  if (hasOwn(body, "cancellationReason")) {
    if (typeof body.cancellationReason !== "string") {
      return {
        error: "Cancellation reason must be a string.",
      };
    }

    const reason = body.cancellationReason.trim();

    if (reason.length > 500) {
      return {
        error: "Cancellation reason cannot exceed 500 characters.",
      };
    }

    data.cancellationReason = reason || null;
  }

  return { data };
};

// Appointment list filters
export const validateAppointmentFilters = (query) => {
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    return { error: "Invalid appointment filters." };
  }

  const allowedFields = [
    "page",
    "limit",
    "status",
    "doctorId",
    "patientId",
  ];

  const requestedFields = Object.keys(query);

  const invalidFields = requestedFields.filter(
    (field) => !allowedFields.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported filters: ${invalidFields.join(", ")}`,
    };
  }

  const pagination = validatePagination(query);

  if (pagination.error) {
    return pagination;
  }

  const data = {
    page: pagination.page,
    limit: pagination.limit,
  };

  if (hasOwn(query, "status")) {
    if (!APPOINTMENT_STATUSES.includes(query.status)) {
      return {
        error: "Invalid appointment status.",
      };
    }

    data.status = query.status;
  }

  if (hasOwn(query, "doctorId")) {
    if (!isValidObjectId(query.doctorId)) {
      return { error: "Invalid doctor ID." };
    }

    data.doctorId = query.doctorId;
  }

  if (hasOwn(query, "patientId")) {
    if (
      typeof query.patientId !== "string" ||
      !query.patientId.trim() ||
      query.patientId.length > 128
    ) {
      return { error: "Invalid patient ID." };
    }

    data.patientId = query.patientId.trim();
  }

  return { data };
};