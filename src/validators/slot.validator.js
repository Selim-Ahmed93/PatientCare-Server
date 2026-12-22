const ALLOWED_FIELDS = [
  "startAt",
  "endAt",
  "timeZone",
  "consultationFee",
  "consultationMode",
];

const ALLOWED_MODES = ["ONLINE", "IN_PERSON"];

const hasOwn = (object, key) =>
  Object.prototype.hasOwnProperty.call(object, key);

const isValidTimeZone = (timeZone) => {
  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone,
    });

    return true;
  } catch {
    return false;
  }
};

const isValidISODate = (value) => {
  if (typeof value !== "string") return false;

  const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);

  if (!hasTimezone || Number.isNaN(Date.parse(value))) {
    return false;
  }

  const datePart = value.split("T")[0];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return false;
  }

  const [year, month, day] = datePart.split("-").map(Number);

  const calendarDate = new Date(
    Date.UTC(year, month - 1, day)
  );

  return (
    calendarDate.getUTCFullYear() === year &&
    calendarDate.getUTCMonth() === month - 1 &&
    calendarDate.getUTCDate() === day
  );
};

const getLocalDateKey = (date, timeZone) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
};

export const validateSlot = (body, partial = false) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid slot data." };
  }

  const requestedFields = Object.keys(body);

  if (requestedFields.length === 0) {
    return { error: "At least one field is required." };
  }

  const invalidFields = requestedFields.filter(
    (field) => !ALLOWED_FIELDS.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported fields: ${invalidFields.join(", ")}`,
    };
  }

  if (!partial) {
    const missingFields = ALLOWED_FIELDS.filter(
      (field) => !hasOwn(body, field)
    );

    if (missingFields.length > 0) {
      return {
        error: `Missing required fields: ${missingFields.join(", ")}`,
      };
    }
  }

  const data = {};

  for (const field of ["startAt", "endAt"]) {
    if (!hasOwn(body, field)) continue;

    if (!isValidISODate(body[field])) {
      return {
        error: `${field} must be a valid ISO date with timezone.`,
      };
    }

    data[field] = new Date(body[field]);
  }

  if (hasOwn(body, "timeZone")) {
    if (
      typeof body.timeZone !== "string" ||
      !isValidTimeZone(body.timeZone)
    ) {
      return { error: "Invalid IANA timezone." };
    }

    data.timeZone = body.timeZone;
  }

  if (hasOwn(body, "consultationFee")) {
    const fee = body.consultationFee;

    if (
      typeof fee !== "number" ||
      !Number.isFinite(fee) ||
      fee <= 0
    ) {
      return {
        error: "Consultation fee must be a positive number.",
      };
    }

    data.consultationFee = fee;
  }

  if (hasOwn(body, "consultationMode")) {
    if (!ALLOWED_MODES.includes(body.consultationMode)) {
      return {
        error: "Consultation mode must be ONLINE or IN_PERSON.",
      };
    }

    data.consultationMode = body.consultationMode;
  }

  const startAt = data.startAt;
  const endAt = data.endAt;

  if (startAt && endAt && startAt >= endAt) {
    return {
      error: "Slot end time must be after start time.",
    };
  }

  if (startAt && endAt) {
    const timeZone = data.timeZone || body.timeZone;

    if (timeZone && isValidTimeZone(timeZone)) {
      const startDateKey = getLocalDateKey(startAt, timeZone);

      const endDateKey = getLocalDateKey(
        new Date(endAt.getTime() - 1),
        timeZone
      );

      if (startDateKey !== endDateKey) {
        return {
          error: "A slot cannot cross the local calendar date.",
        };
      }
    }
  }

  return { data };
};