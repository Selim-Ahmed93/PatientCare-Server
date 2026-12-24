const ALLOWED_FIELDS = ["startDate", "endDate"];
const MAX_RANGE_MS = 366 * 24 * 60 * 60 * 1000;
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

const isLeapYear = (year) =>
  year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);

const isValidCalendarDate = (year, month, day) => {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }

  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  return day <= daysInMonth[month - 1];
};

const parseDateValue = (value, fieldName) => {
  if (typeof value !== "string") {
    return { error: `Invalid ${fieldName}.` };
  }

  const raw = value.trim();

  if (!raw || raw.length > 40) {
    return { error: `Invalid ${fieldName}.` };
  }

  const dateOnlyMatch = DATE_ONLY_PATTERN.exec(raw);

  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);

    if (!isValidCalendarDate(year, month, day)) {
      return { error: `Invalid ${fieldName}.` };
    }

    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(year, month - 1, day);

    return { date, dateOnly: true };
  }

  const isoMatch = ISO_PATTERN.exec(raw);

  if (!isoMatch) {
    return { error: `Invalid ${fieldName}.` };
  }

  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]);
  const day = Number(isoMatch[3]);
  const hour = Number(isoMatch[4]);
  const minute = Number(isoMatch[5]);
  const second = Number(isoMatch[6]);

  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return { error: `Invalid ${fieldName}.` };
  }

  if (isoMatch[8] !== "Z") {
    const offsetHour = Number(isoMatch[8].slice(1, 3));
    const offsetMinute = Number(isoMatch[8].slice(4, 6));

    if (offsetHour > 23 || offsetMinute > 59) {
      return { error: `Invalid ${fieldName}.` };
    }
  }

  const date = new Date(raw);

  if (Number.isNaN(date.getTime())) {
    return { error: `Invalid ${fieldName}.` };
  }

  return { date, dateOnly: false };
};

// Validate optional analytics date range query parameters.
export const validateAnalyticsQuery = (query) => {
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    return { error: "Invalid analytics query." };
  }

  const queryFields = Object.keys(query);
  const invalidFields = queryFields.filter(
    (field) => !ALLOWED_FIELDS.includes(field)
  );

  if (invalidFields.length > 0) {
    return {
      error: `Unsupported query parameters: ${invalidFields.join(", ")}`,
    };
  }

  const hasStartDate = Object.hasOwn(query, "startDate");
  const hasEndDate = Object.hasOwn(query, "endDate");

  if (hasStartDate !== hasEndDate) {
    return {
      error: "startDate and endDate must be provided together.",
    };
  }

  if (!hasStartDate) {
    return { data: { startDate: null, endDate: null } };
  }

  const start = parseDateValue(query.startDate, "startDate");

  if (start.error) {
    return start;
  }

  const end = parseDateValue(query.endDate, "endDate");

  if (end.error) {
    return end;
  }

  const startDate = start.date;
  const endDate = end.dateOnly
    ? new Date(end.date.getTime() + 24 * 60 * 60 * 1000 - 1)
    : end.date;

  if (startDate > endDate) {
    return { error: "startDate cannot be later than endDate." };
  }

  if (endDate.getTime() - startDate.getTime() > MAX_RANGE_MS) {
    return { error: "Analytics date range cannot exceed 366 days." };
  }

  return { data: { startDate, endDate } };
};
