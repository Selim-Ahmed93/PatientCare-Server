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

      const activeDoctor =
        await getActiveDoctorProfileForSlotWrite(
          doctor._id,
          session
        );

      validateDoctorConsultationMode(
        activeDoctor,
        slot.consultationMode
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

      const activeDoctor =
        await getActiveDoctorProfileForSlotWrite(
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

      // Prevent updating past or already started slots.
      if (existingSlot.startAt <= new Date()) {
        throw createError(
          "Past or started slots cannot be updated.",
          409,
          "SLOT_EXPIRED"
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

      validateDoctorConsultationMode(
        activeDoctor,
        updatedData.consultationMode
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

// Build a safe public query for available future slots.
const getPublicSlots = async ({
  doctorId,
  filters,
}) => {
  const match = {
    status: "AVAILABLE",

    // Exclude past and already started slots.
    startAt: {
      $gt: new Date(),
    },
  };

  if (doctorId) {
    match.doctorId = doctorId;
  }

  if (filters.date) {
    match.dateKey = filters.date;
  }

  if (filters.consultationMode) {
    match.consultationMode =
      filters.consultationMode;
  }

  const pipeline = [
    {
      $match: match,
    },
    {
      $lookup: {
        from: COLLECTIONS.DOCTOR_PROFILES,
        localField: "doctorId",
        foreignField: "_id",
        as: "doctor",
      },
    },
    {
      $unwind: "$doctor",
    },
    {
      // Verify the linked BetterAuth user.
      $lookup: {
        from: "user",
        let: {
          doctorUserId: "$doctor.userId",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $eq: [
                  {
                    $toLower: {
                      $toString: "$_id",
                    },
                  },
                  {
                    $toLower: "$$doctorUserId",
                  },
                ],
              },
              status: "ACTIVE",
              role: "OPERATOR",
            },
          },
          {
            $project: {
              _id: 1,
            },
          },
          {
            $limit: 1,
          },
        ],
        as: "doctorUser",
      },
    },
    {
      $unwind: "$doctorUser",
    },
    {
      // Verify the doctor's department.
      $lookup: {
        from: COLLECTIONS.DEPARTMENTS,
        localField: "doctor.departmentId",
        foreignField: "_id",
        as: "doctorDepartment",
      },
    },
    {
      $unwind: "$doctorDepartment",
    },
    {
      $match: {
        "doctor.verificationStatus": "APPROVED",
        "doctor.accountStatus": "ACTIVE",
        "doctorDepartment.isActive": true,
        ...(filters.departmentId
          ? {
              "doctor.departmentId":
                filters.departmentId,
            }
          : {}),
      },
    },
    {
      $facet: {
        metadata: [
          {
            $count: "total",
          },
        ],
        slots: [
          {
            $sort: {
              dateKey: 1,
              startAt: 1,
            },
          },
          {
            $skip:
              (filters.page - 1) * filters.limit,
          },
          {
            $limit: filters.limit,
          },
          {
            $project: {
              _id: 1,
              dateKey: 1,
              timeZone: 1,
              startAt: 1,
              endAt: 1,
              consultationFee: 1,
              consultationMode: 1,
              status: 1,

              doctor: {
                _id: "$doctor._id",
                professionalTitle:
                  "$doctor.professionalTitle",
                specialization:
                  "$doctor.specialization",
                departmentId:
                  "$doctor.departmentId",
                clinicName:
                  "$doctor.clinicName",
                location:
                  "$doctor.location",
                experienceYears:
                  "$doctor.experienceYears",
                averageRating:
                  "$doctor.averageRating",
                totalRatings:
                  "$doctor.totalRatings",
              },
            },
          },
        ],
      },
    },
  ];

  const [result] = await getSlotCollection()
    .aggregate(pipeline)
    .toArray();

  const total = result?.metadata?.[0]?.total ?? 0;

  return {
    slots: result?.slots ?? [],
    pagination: {
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

// GET /api/v1/slots/available
export const getAvailableSlots = async (
  filters,
  doctorId
) => {
  return getPublicSlots({
    doctorId,
    filters,
  });
};

// GET /api/v1/slots/doctor/:doctorId
export const getDoctorAvailableSlots = async (
  doctorId,
  filters
) => {
  if (
    typeof doctorId !== "string" ||
    !doctorId.trim() ||
    doctorId.length > 100
  ) {
    throw createError(
      "Invalid doctor ID.",
      400,
      "INVALID_DOCTOR_ID"
    );
  }

  const doctorConditions = [
    {
      userId: doctorId,
    },
  ];

  if (ObjectId.isValid(doctorId)) {
    doctorConditions.push({
      _id: new ObjectId(doctorId),
    });
  }

  const doctor = await getDoctorCollection().findOne({
    $or: doctorConditions,
    verificationStatus: "APPROVED",
    accountStatus: "ACTIVE",
  });

  if (!doctor) {
    throw createError(
      "Doctor not found or not available.",
      404,
      "DOCTOR_NOT_FOUND"
    );
  }

  return getPublicSlots({
    doctorId: doctor._id,
    filters,
  });
};

// Get the latest active doctor profile inside a transaction.
const getActiveDoctorProfileForSlotWrite = async (
  doctorId,
  session
) => {
  const doctor = await getDoctorCollection().findOne(
    {
      _id: doctorId,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    { session }
  );

  if (!doctor) {
    throw createError(
      "Doctor profile is not available.",
      403,
      "DOCTOR_NOT_AVAILABLE"
    );
  }

  return doctor;
};

// Validate whether the doctor supports the requested consultation mode.
const validateDoctorConsultationMode = (
  doctor,
  consultationMode
) => {
  if (
    !Array.isArray(doctor.consultationModes) ||
    !doctor.consultationModes.includes(consultationMode)
  ) {
    throw createError(
      "This consultation mode is not supported by the doctor.",
      400,
      "UNSUPPORTED_CONSULTATION_MODE"
    );
  }
};
