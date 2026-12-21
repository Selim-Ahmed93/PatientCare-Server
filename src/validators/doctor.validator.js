import { ObjectId } from "mongodb";

const ALLOWED_FIELDS = [
  "professionalTitle",
  "specialization",
  "departmentId",
  "qualifications",
  "experienceYears",
  "licenseNumber",
  "clinicName",
  "consultationFee",
  "consultationModes",
  "location",
];

const REQUIRED_FIELDS = [
  "professionalTitle",
  "specialization",
  "departmentId",
  "qualifications",
  "experienceYears",
  "licenseNumber",
  "consultationFee",
  "consultationModes",
  "location",
];

const hasOwn = (object, key) =>
  Object.prototype.hasOwnProperty.call(object, key);

export const validateDoctorProfile = (body, partial = false) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid doctor profile data." };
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
    const missingFields = REQUIRED_FIELDS.filter(
      (field) => !hasOwn(body, field)
    );

    if (missingFields.length > 0) {
      return {
        error: `Missing required fields: ${missingFields.join(", ")}`,
      };
    }
  }

  const data = {};

  // Professional title and specialization
  for (const field of ["professionalTitle", "specialization"]) {
    if (!hasOwn(body, field)) continue;

    if (typeof body[field] !== "string") {
      return { error: `${field} must be a string.` };
    }

    const value = body[field].trim();

    if (value.length < 2 || value.length > 120) {
      return {
        error: `${field} must be between 2 and 120 characters.`,
      };
    }

    data[field] = value;
  }

  // Department ID
  if (hasOwn(body, "departmentId")) {
    if (
      typeof body.departmentId !== "string" ||
      !/^[a-f\d]{24}$/i.test(body.departmentId)
    ) {
      return { error: "Invalid department ID." };
    }

    data.departmentId = new ObjectId(body.departmentId);
  }

  // Qualifications
  if (hasOwn(body, "qualifications")) {
    if (
      !Array.isArray(body.qualifications) ||
      body.qualifications.length === 0 ||
      body.qualifications.length > 15
    ) {
      return {
        error: "Provide between 1 and 15 qualifications.",
      };
    }

    const qualifications = [];

    for (const qualification of body.qualifications) {
      if (typeof qualification !== "string") {
        return {
          error: "Each qualification must be a string.",
        };
      }

      const value = qualification.trim();

      if (!value || value.length > 150) {
        return {
          error: "Each qualification must be between 1 and 150 characters.",
        };
      }

      qualifications.push(value);
    }

    data.qualifications = [...new Set(qualifications)];
  }

  // Experience
  if (hasOwn(body, "experienceYears")) {
    const experience = body.experienceYears;

    if (
      typeof experience !== "number" ||
      !Number.isInteger(experience) ||
      experience < 0
    ) {
      return {
        error: "Experience years must be a non-negative integer.",
      };
    }

    data.experienceYears = experience;
  }

  // Medical license number
  if (hasOwn(body, "licenseNumber")) {
    if (typeof body.licenseNumber !== "string") {
      return { error: "License number must be a string." };
    }

    const licenseNumber = body.licenseNumber.trim();

    if (licenseNumber.length < 3 || licenseNumber.length > 100) {
      return {
        error: "License number must be between 3 and 100 characters.",
      };
    }

    data.licenseNumber = licenseNumber;
  }

  // Clinic name
  if (hasOwn(body, "clinicName")) {
    if (typeof body.clinicName !== "string") {
      return { error: "Clinic name must be a string." };
    }

    const clinicName = body.clinicName.trim();

    if (clinicName.length > 150) {
      return {
        error: "Clinic name cannot exceed 150 characters.",
      };
    }

    data.clinicName = clinicName;
  }

  // Consultation fee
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

  // Consultation modes
  if (hasOwn(body, "consultationModes")) {
    const allowedModes = ["ONLINE", "IN_PERSON"];

    if (
      !Array.isArray(body.consultationModes) ||
      body.consultationModes.length === 0 ||
      body.consultationModes.some(
        (mode) => !allowedModes.includes(mode)
      )
    ) {
      return {
        error: "Consultation modes must contain ONLINE or IN_PERSON.",
      };
    }

    data.consultationModes = [...new Set(body.consultationModes)];
  }

  // Location
  if (hasOwn(body, "location")) {
    const location = body.location;

    if (
      !location ||
      typeof location !== "object" ||
      Array.isArray(location)
    ) {
      return { error: "Invalid location data." };
    }

    const allowedLocationFields = ["city", "state", "country"];

    const invalidLocationFields = Object.keys(location).filter(
      (field) => !allowedLocationFields.includes(field)
    );

    if (invalidLocationFields.length > 0) {
      return {
        error: "Unsupported location fields.",
      };
    }

    const city = location.city;
    const state = location.state ?? "";
    const country = location.country;

    if (
      typeof city !== "string" ||
      typeof state !== "string" ||
      typeof country !== "string" ||
      !city.trim() ||
      !country.trim() ||
      city.length > 100 ||
      state.length > 100 ||
      country.length > 100
    ) {
      return {
        error: "Valid city and country are required.",
      };
    }

    data.location = {
      city: city.trim(),
      state: state.trim(),
      country: country.trim(),
    };
  }

  return { data };
};