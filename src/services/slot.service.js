import { ObjectId } from "mongodb";

import {
  getDatabase,
  getMongoClient,
} from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";

const ACTIVE_SLOT_STATUSES = [
  "AVAILABLE",
  "HELD",
  "BOOKED",
];

const getDoctorCollection = () =>
  getDatabase().collection(COLLECTIONS.DOCTOR_PROFILES);

const getSlotCollection = () =>
  getDatabase().collection(COLLECTIONS.AVAILABILITY_SLOTS);

const createError = (message, statusCode, code) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

const getDoctorProfile = async (userId) => {
  const doctor = await getDoctorCollection().findOne({
    userId,
  });

  if (!doctor) {
    throw createError(
      "Doctor profile not found.",
      404,
      "DOCTOR_NOT_FOUND"
    );
  }

  if (
    doctor.verificationStatus !== "APPROVED" ||
    doctor.accountStatus !== "ACTIVE"
  ) {
    throw createError(
      "Only approved and active doctors can manage slots.",
      403,
      "DOCTOR_NOT_APPROVED"
    );
  }

  return doctor;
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

// Validate complete slot time window.
const validateSlotWindow = (
  startAt,
  endAt,
  timeZone,
  rejectPast = false
) => {
  if (
    !(startAt instanceof Date) ||
    !(endAt instanceof Date) ||
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime())
  ) {
    throw createError(
      "Invalid slot date or time.",
      400,
      "INVALID_SLOT_WINDOW"
    );
  }

  if (startAt >= endAt) {
    throw createError(
      "Slot end time must be after start time.",
      400,
      "INVALID_SLOT_WINDOW"
    );
  }

  if (
    typeof timeZone !== "string" ||
    !timeZone.trim()
  ) {
    throw createError(
      "A valid IANA timezone is required.",
      400,
      "INVALID_TIMEZONE"
    );
  }

  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone,
    });
  } catch {
    throw createError(
      "Invalid IANA timezone.",
      400,
      "INVALID_TIMEZONE"
    );
  }

  if (rejectPast && startAt <= new Date()) {
    throw createError(
      "Slot must start in the future.",
      400,
      "PAST_SLOT"
    );
  }

  const startDateKey = getLocalDateKey(
    startAt,
    timeZone
  );

  const endDateKey = getLocalDateKey(
    new Date(endAt.getTime() - 1),
    timeZone
  );

  if (startDateKey !== endDateKey) {
    throw createError(
      "A slot cannot cross the local calendar date.",
      400,
      "INVALID_SLOT_DATE"
    );
  }

  return startDateKey;
};

const validateSlotId = (slotId) => {
  if (!ObjectId.isValid(slotId)) {
    throw createError(
      "Invalid slot ID.",
      400,
      "INVALID_SLOT_ID"
    );
  }

  return new ObjectId(slotId);
};

// Writes to the doctor document to serialize concurrent slot changes.
const acquireDoctorWriteLock = async (
  doctorId,
  session
) => {
  const result = await getDoctorCollection().updateOne(
    {
      _id: doctorId,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    {
      $inc: {
        slotWriteVersion: 1,
      },
    },
    { session }
  );

  if (result.matchedCount !== 1) {
    throw createError(
      "Doctor is not approved or active.",
      403,
      "DOCTOR_NOT_AVAILABLE"
    );
  }
};

const findOverlappingSlot = async ({
  doctorId,
  startAt,
  endAt,
  excludeSlotId,
  session,
}) => {
  const filter = {
    doctorId,
    status: {
      $in: ACTIVE_SLOT_STATUSES,
    },
    startAt: {
      $lt: endAt,
    },
    endAt: {
      $gt: startAt,
    },
  };

  if (excludeSlotId) {
    filter._id = {
      $ne: excludeSlotId,
    };
  }

  return getSlotCollection().findOne(
    filter,
    { session }
  );
};

// Create a new availability slot.
export const createSlot = async (userId, slotData) => {
  const doctor = await getDoctorProfile(userId);

  const now = new Date();

  const dateKey = validateSlotWindow(
    slotData.startAt,
    slotData.endAt,
    slotData.timeZone,
    true
  );

  const slot = {
    doctorId: doctor._id,

    dateKey,
    timeZone: slotData.timeZone,

    startAt: slotData.startAt,
    endAt: slotData.endAt,

    consultationFee: slotData.consultationFee,
    consultationMode: slotData.consultationMode,

    status: "AVAILABLE",

    createdAt: now,
    updatedAt: now,
  };

  const session = getMongoClient().startSession();

  let createdSlotId;

  try {
    await session.withTransaction(async () => {
      await acquireDoctorWriteLock(
        doctor._id,
        session
      );

      const overlappingSlot = await findOverlappingSlot({
        doctorId: doctor._id,
        startAt: slot.startAt,
        endAt: slot.endAt,
        session,
      });

      if (overlappingSlot) {
        throw createError(
          "This time overlaps with an existing slot.",
          409,
          "SLOT_TIME_CONFLICT"
        );
      }

      const result = await getSlotCollection().insertOne(
        slot,
        { session }
      );

      createdSlotId = result.insertedId;
    });

    return getSlotCollection().findOne({
      _id: createdSlotId,
    });
  } finally {
    await session.endSession();
  }
};

// Get all slots belonging to the authenticated doctor.
export const getMySlots = async (userId) => {
  const doctor = await getDoctorProfile(userId);

  return getSlotCollection()
    .find({
      doctorId: doctor._id,
    })
    .sort({
      dateKey: 1,
      startAt: 1,
    })
    .toArray();
};

// Update an existing available slot.
export const updateSlot = async (
  userId,
  slotId,
  updates
) => {
  const doctor = await getDoctorProfile(userId);
  const objectId = validateSlotId(slotId);

  const session = getMongoClient().startSession();

  try {
    await session.withTransaction(async () => {
      await acquireDoctorWriteLock(
        doctor._id,
        session
      );

      const existingSlot = await getSlotCollection().findOne(
        {
          _id: objectId,
          doctorId: doctor._id,
          status: "AVAILABLE",
        },
        { session }
      );

      if (!existingSlot) {
        throw createError(
          "Available slot not found.",
          404,
          "SLOT_NOT_FOUND"
        );
      }

      const updatedData = {
        ...existingSlot,
        ...updates,
      };

      const timingChanged = [
        "startAt",
        "endAt",
        "timeZone",
      ].some((field) =>
        Object.hasOwn(updates, field)
      );

      const dateKey = validateSlotWindow(
        updatedData.startAt,
        updatedData.endAt,
        updatedData.timeZone,
        timingChanged
      );

      const overlappingSlot = await findOverlappingSlot({
        doctorId: doctor._id,
        startAt: updatedData.startAt,
        endAt: updatedData.endAt,
        excludeSlotId: objectId,
        session,
      });

      if (overlappingSlot) {
        throw createError(
          "Updated time overlaps with another slot.",
          409,
          "SLOT_TIME_CONFLICT"
        );
      }

      const result = await getSlotCollection().updateOne(
        {
          _id: objectId,
          doctorId: doctor._id,
          status: "AVAILABLE",
        },
        {
          $set: {
            ...updates,
            dateKey,
            updatedAt: new Date(),
          },
        },
        { session }
      );

      if (result.matchedCount !== 1) {
        throw createError(
          "Slot could not be updated.",
          409,
          "SLOT_UPDATE_CONFLICT"
        );
      }
    });

    return getSlotCollection().findOne({
      _id: objectId,
      doctorId: doctor._id,
    });
  } finally {
    await session.endSession();
  }
};

// Soft cancel an available slot.
export const cancelSlot = async (userId, slotId) => {
  const doctor = await getDoctorProfile(userId);
  const objectId = validateSlotId(slotId);

  const session = getMongoClient().startSession();

  try {
    await session.withTransaction(async () => {
      await acquireDoctorWriteLock(
        doctor._id,
        session
      );

      const result = await getSlotCollection().updateOne(
        {
          _id: objectId,
          doctorId: doctor._id,
          status: "AVAILABLE",
        },
        {
          $set: {
            status: "CANCELLED",
            updatedAt: new Date(),
          },
        },
        { session }
      );

      if (result.matchedCount !== 1) {
        throw createError(
          "Available slot not found or cannot be cancelled.",
          404,
          "SLOT_NOT_CANCELLABLE"
        );
      }
    });

    return getSlotCollection().findOne({
      _id: objectId,
      doctorId: doctor._id,
    });
  } finally {
    await session.endSession();
  }
};