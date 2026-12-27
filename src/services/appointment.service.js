import { ObjectId } from "mongodb";

import {
  getDatabase,
  getMongoClient,
} from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";
import { USER_ROLES } from "../constants/roles.js";

const HOLD_DURATION_MS = 10 * 60 * 1000;

const DOCTOR_QUEUE_STATUSES = [
  "CONFIRMED",
  "IN_PROGRESS",
];

const getCollection = (name) =>
  getDatabase().collection(name);

const getAppointmentCollection = () =>
  getCollection(COLLECTIONS.APPOINTMENTS);

const getSlotCollection = () =>
  getCollection(COLLECTIONS.AVAILABILITY_SLOTS);

const getDoctorCollection = () =>
  getCollection(COLLECTIONS.DOCTOR_PROFILES);

const createError = (message, statusCode, code) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

const validateObjectId = (id, fieldName = "ID") => {
  if (!ObjectId.isValid(id)) {
    throw createError(
      `Invalid ${fieldName}.`,
      400,
      "INVALID_ID"
    );
  }

  return new ObjectId(id);
};

const validatePagination = (filters = {}) => {
  const page = Number(filters.page ?? 1);
  const limit = Number(filters.limit ?? 10);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw createError(
      "Invalid pagination parameters.",
      400,
      "INVALID_PAGINATION"
    );
  }

  return { page, limit };
};

const buildPagination = (total, page, limit) => ({
  total,
  page,
  limit,
  totalPages: Math.ceil(total / limit),
});

// Serialize booking and slot changes for the same doctor.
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

const getDoctorProfileForUser = async (
  userId,
  session
) => {
  const doctor = await getDoctorCollection().findOne(
    {
      userId,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    { session }
  );

  if (!doctor) {
    throw createError(
      "Active approved doctor profile not found.",
      403,
      "DOCTOR_NOT_AVAILABLE"
    );
  }

  return doctor;
};

// Create a booking and temporarily reserve its slot.
export const createAppointment = async (
  patientId,
  slotId
) => {
  if (!patientId || typeof patientId !== "string") {
    throw createError(
      "Authenticated patient is required.",
      401,
      "PATIENT_REQUIRED"
    );
  }

  const slotObjectId = validateObjectId(
    slotId,
    "slot ID"
  );

  const session = getMongoClient().startSession();

  let appointmentId;

  try {
    await session.withTransaction(async () => {
      const slot = await getSlotCollection().findOne(
        {
          _id: slotObjectId,
        },
        { session }
      );

      if (!slot) {
        throw createError(
          "Appointment slot not found.",
          404,
          "SLOT_NOT_FOUND"
        );
      }

      if (slot.status !== "AVAILABLE") {
        throw createError(
          "This slot is no longer available.",
          409,
          "SLOT_NOT_AVAILABLE"
        );
      }

      if (
        !(slot.startAt instanceof Date) ||
        slot.startAt <= new Date()
      ) {
        throw createError(
          "Past or already started slots cannot be booked.",
          409,
          "SLOT_EXPIRED"
        );
      }

      await acquireDoctorWriteLock(
        slot.doctorId,
        session
      );

      const doctor = await getDoctorCollection().findOne(
        {
          _id: slot.doctorId,
          verificationStatus: "APPROVED",
          accountStatus: "ACTIVE",
        },
        { session }
      );

      if (!doctor) {
        throw createError(
          "Doctor is not available for booking.",
          409,
          "DOCTOR_NOT_AVAILABLE"
        );
      }

      if (
        !Array.isArray(doctor.consultationModes) ||
        !doctor.consultationModes.includes(
          slot.consultationMode
        )
      ) {
        throw createError(
          "Doctor no longer supports this consultation mode.",
          409,
          "CONSULTATION_MODE_UNAVAILABLE"
        );
      }

      const now = new Date();

      const holdExpiresAt = new Date(
        now.getTime() + HOLD_DURATION_MS
      );

      // Reserve the slot using a conditional update.
      const slotUpdate = await getSlotCollection().updateOne(
        {
          _id: slotObjectId,
          doctorId: doctor._id,
          status: "AVAILABLE",
          startAt: { $gt: now },
        },
        {
          $set: {
            status: "HELD",
            updatedAt: now,
          },
        },
        { session }
      );

      if (slotUpdate.modifiedCount !== 1) {
        throw createError(
          "This slot has already been reserved.",
          409,
          "SLOT_RESERVATION_CONFLICT"
        );
      }

      const appointment = {
        patientId,
        doctorId: doctor._id,
        slotId: slotObjectId,

        appointmentDate: slot.startAt,
        startAt: slot.startAt,
        endAt: slot.endAt,

        timeZone: slot.timeZone,
        consultationMode: slot.consultationMode,

        // Preserve the fee at the time of booking.
        consultationFee: slot.consultationFee,

        status: "PENDING_PAYMENT",

        holdExpiresAt,

        cancellationReason: null,

        createdAt: now,
        updatedAt: now,
      };

      const result = await getAppointmentCollection()
        .insertOne(appointment, { session });

      appointmentId = result.insertedId;
    });

    return getAppointmentCollection().findOne({
      _id: appointmentId,
    });
  } finally {
    await session.endSession();
  }
};


// Get the authenticated patient's appointments with doctor summaries.
export const getMyAppointments = async (
  patientId,
  filters = {}
) => {
  const { page, limit } = validatePagination(filters);

  const filter = {
    patientId,
  };

  if (filters.status) {
    filter.status = filters.status;
  }

  const collection = getAppointmentCollection();

  const [total, appointments] = await Promise.all([
    collection.countDocuments(filter),

    collection.aggregate([
      { $match: filter },

      { $sort: { createdAt: -1 } },

      { $skip: (page - 1) * limit },

      { $limit: limit },

      {
        $lookup: {
          from: COLLECTIONS.DOCTOR_PROFILES,
          localField: "doctorId",
          foreignField: "_id",
          as: "doctorProfile",
        },
      },

      {
        $unwind: {
          path: "$doctorProfile",
          preserveNullAndEmptyArrays: true,
        },
      },

      {
        $lookup: {
          from: "user",
          let: {
            doctorUserId: "$doctorProfile.userId",
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: [
                    { $toLower: { $toString: "$_id" } },
                    { $toLower: "$$doctorUserId" },
                  ],
                },
              },
            },
            {
              $project: {
                _id: 0,
                name: 1,
                image: 1,
              },
            },
            { $limit: 1 },
          ],
          as: "doctorAccount",
        },
      },

      {
        $lookup: {
          from: COLLECTIONS.DEPARTMENTS,
          localField: "doctorProfile.departmentId",
          foreignField: "_id",
          as: "doctorDepartment",
        },
      },

      {
        $addFields: {
          doctor: {
            $cond: [
              { $ne: ["$doctorProfile", null] },
              {
                id: "$doctorId",
                name: {
                  $ifNull: [
                    { $arrayElemAt: ["$doctorAccount.name", 0] },
                    "Doctor",
                  ],
                },
                image: {
                  $ifNull: [
                    { $arrayElemAt: ["$doctorAccount.image", 0] },
                    null,
                  ],
                },
                professionalTitle: "$doctorProfile.professionalTitle",
                specialization: "$doctorProfile.specialization",
                department: {
                  $cond: [
                    {
                      $gt: [
                        { $size: "$doctorDepartment" },
                        0,
                      ],
                    },
                    {
                      id: {
                        $arrayElemAt: [
                          "$doctorDepartment._id",
                          0,
                        ],
                      },
                      name: {
                        $arrayElemAt: [
                          "$doctorDepartment.name",
                          0,
                        ],
                      },
                      slug: {
                        $arrayElemAt: [
                          "$doctorDepartment.slug",
                          0,
                        ],
                      },
                    },
                    null,
                  ],
                },
              },
              null,
            ],
          },
        },
      },

      {
        $project: {
          doctorProfile: 0,
          doctorAccount: 0,
          doctorDepartment: 0,
        },
      },
    ]).toArray(),
  ]);

  return {
    appointments,
    pagination: buildPagination(total, page, limit),
  };
};

// Get one appointment with owner/doctor/admin authorization.
export const getAppointmentById = async (
  appointmentId,
  userId,
  role
) => {
  const objectId = validateObjectId(
    appointmentId,
    "appointment ID"
  );

  const appointment = await getAppointmentCollection()
    .findOne({ _id: objectId });

  if (!appointment) {
    throw createError(
      "Appointment not found.",
      404,
      "APPOINTMENT_NOT_FOUND"
    );
  }

  if (role === USER_ROLES.ADMIN) {
    return appointment;
  }

  if (
    role === USER_ROLES.USER &&
    appointment.patientId === userId
  ) {
    return appointment;
  }

  if (role === USER_ROLES.OPERATOR) {
    const doctor = await getDoctorCollection().findOne({
      userId,
      _id: appointment.doctorId,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    });

    if (doctor) {
      return appointment;
    }
  }

  throw createError(
    "You are not authorized to access this appointment.",
    403,
    "APPOINTMENT_ACCESS_DENIED"
  );
};

// Cancel an unpaid appointment and release its held slot.
export const cancelAppointment = async (
  patientId,
  appointmentId,
  cancellationReason = null
) => {
  const objectId = validateObjectId(
    appointmentId,
    "appointment ID"
  );

  const session = getMongoClient().startSession();

  try {
    await session.withTransaction(async () => {
      const appointment = await getAppointmentCollection()
        .findOne(
          {
            _id: objectId,
            patientId,
          },
          { session }
        );

      if (!appointment) {
        throw createError(
          "Appointment not found.",
          404,
          "APPOINTMENT_NOT_FOUND"
        );
      }

      if (appointment.status !== "PENDING_PAYMENT") {
        throw createError(
          "Only appointments awaiting payment can be cancelled here.",
          409,
          "APPOINTMENT_NOT_CANCELLABLE"
        );
      }

      const now = new Date();

      if (
        !appointment.holdExpiresAt ||
        appointment.holdExpiresAt <= now
      ) {
        throw createError(
          "The booking hold has expired.",
          409,
          "APPOINTMENT_HOLD_EXPIRED"
        );
      }

      await acquireDoctorWriteLock(
        appointment.doctorId,
        session
      );

      const appointmentUpdate =
        await getAppointmentCollection().updateOne(
          {
            _id: objectId,
            patientId,
            status: "PENDING_PAYMENT",
            holdExpiresAt: { $gt: now },
          },
          {
            $set: {
              status: "CANCELLED",
              cancellationReason,
              updatedAt: now,
            },
          },
          { session }
        );

      if (appointmentUpdate.modifiedCount !== 1) {
        throw createError(
          "Appointment could not be cancelled.",
          409,
          "APPOINTMENT_CANCELLATION_CONFLICT"
        );
      }

      const slotUpdate = await getSlotCollection().updateOne(
        {
          _id: appointment.slotId,
          doctorId: appointment.doctorId,
          status: "HELD",
        },
        {
          $set: {
            status: "AVAILABLE",
            updatedAt: now,
          },
        },
        { session }
      );

      if (slotUpdate.modifiedCount !== 1) {
        throw createError(
          "Reserved slot could not be released.",
          409,
          "SLOT_RELEASE_CONFLICT"
        );
      }
    });

    return getAppointmentCollection().findOne({
      _id: objectId,
    });
  } finally {
    await session.endSession();
  }
};

// Get the authenticated doctor's appointment queue.
export const getDoctorAppointments = async (userId, filters = {}) => {
  const { page, limit } = validatePagination(filters);

  const doctor = await getDoctorProfileForUser(userId);

  const filter = {
    doctorId: doctor._id,
    status: { $in: DOCTOR_QUEUE_STATUSES },
  };

  if (filters.status) {
    if (!DOCTOR_QUEUE_STATUSES.includes(filters.status)) {
      throw createError(
        "Invalid doctor queue status.",
        400,
        "INVALID_APPOINTMENT_STATUS"
      );
    }

    filter.status = filters.status;
  }

  const collection = getAppointmentCollection();

  const [total, appointments] = await Promise.all([
    collection.countDocuments(filter),

    collection.aggregate([
      { $match: filter },

      { $sort: { appointmentDate: 1 } },

      { $skip: (page - 1) * limit },

      { $limit: limit },

      {
        $lookup: {
          from: "user",
          let: { patientId: "$patientId" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: ["$_id", "$$patientId"],
                },
              },
            },
            {
              $project: {
                _id: 0,
                name: 1,
                phone: 1,
                image: 1,
              },
            },
            { $limit: 1 },
          ],
          as: "patientAccount",
        },
      },

      {
        $addFields: {
          patient: {
            id: "$patientId",
            name: {
              $ifNull: [
                { $arrayElemAt: ["$patientAccount.name", 0] },
                "Patient",
              ],
            },
            phone: {
              $ifNull: [
                { $arrayElemAt: ["$patientAccount.phone", 0] },
                null,
              ],
            },
            image: {
              $ifNull: [
                { $arrayElemAt: ["$patientAccount.image", 0] },
                null,
              ],
            },
          },
        },
      },

      {
        $project: {
          patientAccount: 0,
        },
      },
    ]).toArray(),
  ]);

  return {
    appointments,
    pagination: buildPagination(total, page, limit),
  };
};

// Start a confirmed appointment assigned to this doctor.
// Start a confirmed appointment.
export const startAppointment = async (
  userId,
  appointmentId
) => {
  const objectId = validateObjectId(
    appointmentId,
    "appointment ID"
  );

  const session = getMongoClient().startSession();

  try {
    await session.withTransaction(async () => {
      const doctor = await getDoctorProfileForUser(
        userId,
        session
      );

      await acquireDoctorWriteLock(
        doctor._id,
        session
      );

      const result = await getAppointmentCollection().updateOne(
        {
          _id: objectId,
          doctorId: doctor._id,
          status: "CONFIRMED",
        },
        {
          $set: {
            status: "IN_PROGRESS",
            startedAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { session }
      );

      if (result.modifiedCount !== 1) {
        throw createError(
          "Confirmed appointment not found or cannot be started.",
          409,
          "APPOINTMENT_START_CONFLICT"
        );
      }
    });

    return getAppointmentCollection().findOne({
      _id: objectId,
    });
  } finally {
    await session.endSession();
  }
};

// Complete an appointment currently in progress.
// Complete an appointment currently in progress.
export const completeAppointment = async (
  userId,
  appointmentId
) => {
  const objectId = validateObjectId(
    appointmentId,
    "appointment ID"
  );

  const session = getMongoClient().startSession();

  try {
    await session.withTransaction(async () => {
      const doctor = await getDoctorProfileForUser(
        userId,
        session
      );

      await acquireDoctorWriteLock(
        doctor._id,
        session
      );

      const result = await getAppointmentCollection().updateOne(
        {
          _id: objectId,
          doctorId: doctor._id,
          status: "IN_PROGRESS",
        },
        {
          $set: {
            status: "COMPLETED",
            completedAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { session }
      );

      if (result.modifiedCount !== 1) {
        throw createError(
          "In-progress appointment not found or cannot be completed.",
          409,
          "APPOINTMENT_COMPLETION_CONFLICT"
        );
      }
    });

    // Completed appointments keep their slot BOOKED.
    return getAppointmentCollection().findOne({
      _id: objectId,
    });
  } finally {
    await session.endSession();
  }
};

// Admin: list all appointments with optional filters.
export const getAdminAppointments = async (
  filters = {}
) => {
  const { page, limit } = validatePagination(filters);

  const filter = {};

  if (filters.status) {
    filter.status = filters.status;
  }

  if (filters.doctorId) {
    filter.doctorId = validateObjectId(
      filters.doctorId,
      "doctor ID"
    );
  }

  if (filters.patientId) {
    filter.patientId = filters.patientId;
  }

  const collection = getAppointmentCollection();

  const [total, appointments] = await Promise.all([
    collection.countDocuments(filter),

    collection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);

  return {
    appointments,
    pagination: buildPagination(total, page, limit),
  };
};