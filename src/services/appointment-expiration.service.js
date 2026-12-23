import {
  getDatabase,
  getMongoClient,
} from "../config/database.js";

import { COLLECTIONS } from "../database/collection-names.js";

const getAppointmentCollection = () =>
  getDatabase().collection(COLLECTIONS.APPOINTMENTS);

const getSlotCollection = () =>
  getDatabase().collection(COLLECTIONS.AVAILABILITY_SLOTS);

const getDoctorCollection = () =>
  getDatabase().collection(COLLECTIONS.DOCTOR_PROFILES);

const createError = (message, code) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

// Serialize expiration with other doctor slot operations.
// Unlike booking, expiration must also work for suspended doctors.
const acquireExpirationWriteLock = async (
  doctorId,
  session
) => {
  const result = await getDoctorCollection().updateOne(
    {
      _id: doctorId,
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
      "Doctor record not found during appointment expiration.",
      "EXPIRATION_DOCTOR_NOT_FOUND"
    );
  }
};

// Expire one appointment and release its reserved slot atomically.
const expireAppointment = async (
  appointmentId,
  now
) => {
  const session = getMongoClient().startSession();

  try {
    return await session.withTransaction(async () => {
      const appointment =
        await getAppointmentCollection().findOne(
          {
            _id: appointmentId,
            status: "PENDING_PAYMENT",
            holdExpiresAt: {
              $lte: now,
            },
          },
          { session }
        );

      // Another worker or cancellation already processed it.
      if (!appointment) {
        return "SKIPPED";
      }

      await acquireExpirationWriteLock(
        appointment.doctorId,
        session
      );

      // Conditional update protects against concurrent changes.
      const appointmentUpdate =
        await getAppointmentCollection().updateOne(
          {
            _id: appointmentId,
            doctorId: appointment.doctorId,
            slotId: appointment.slotId,
            status: "PENDING_PAYMENT",
            holdExpiresAt: {
              $lte: now,
            },
          },
          {
            $set: {
              status: "EXPIRED",
              updatedAt: now,
            },
          },
          { session }
        );

      if (appointmentUpdate.modifiedCount !== 1) {
        return "SKIPPED";
      }

      // Release only the slot reserved by this appointment.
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
        // Throwing rolls back the appointment expiration too.
        throw createError(
          "Reserved slot could not be released during expiration.",
          "EXPIRATION_SLOT_RELEASE_CONFLICT"
        );
      }

      return "EXPIRED";
    });
  } finally {
    await session.endSession();
  }
};

// Process a batch of expired appointment holds.
export const expirePendingAppointments = async ({
  batchSize = 100,
  now = new Date(),
} = {}) => {
  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 500
  ) {
    throw new Error(
      "Expiration batch size must be between 1 and 500."
    );
  }

  if (
    !(now instanceof Date) ||
    Number.isNaN(now.getTime())
  ) {
    throw new Error("Invalid expiration reference time.");
  }

  const candidates = await getAppointmentCollection()
    .find(
      {
        status: "PENDING_PAYMENT",
        holdExpiresAt: {
          $lte: now,
        },
      },
      {
        projection: {
          _id: 1,
        },
      }
    )
    .sort({
      holdExpiresAt: 1,
    })
    .limit(batchSize)
    .toArray();

  const stats = {
    scanned: candidates.length,
    expired: 0,
    skipped: 0,
    failed: 0,
  };

  for (const candidate of candidates) {
    try {
      const result = await expireAppointment(
        candidate._id,
        now
      );

      if (result === "EXPIRED") {
        stats.expired += 1;
      } else {
        stats.skipped += 1;
      }
    } catch (error) {
      stats.failed += 1;

      console.error(
        `Appointment expiration failed (${candidate._id}):`,
        error.message
      );
    }
  }

  return stats;
};