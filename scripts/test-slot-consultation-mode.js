import { randomUUID } from "node:crypto";

import {
  connectDatabase,
  getDatabase,
  closeDatabase,
} from "../src/config/database.js";

import { COLLECTIONS } from "../src/database/collection-names.js";

import {
  createSlot,
  updateSlot,
} from "../src/services/slot.service.js";

const testUserId = `consultation-mode-test-${randomUUID()}`;

const unsupportedModeMessage =
  "This consultation mode is not supported by the doctor.";

let doctorId = null;
let db = null;

const expectSlotError = async (
  operation,
  expectedCode,
  expectedMessage
) => {
  try {
    await operation();
  } catch (error) {
    if (error.code !== expectedCode) {
      throw new Error(
        `Expected error code ${expectedCode}, received ${error.code}: ${error.message}`
      );
    }

    if (error.statusCode !== 400) {
      throw new Error(
        `Expected HTTP status 400, received ${error.statusCode}.`
      );
    }

    if (expectedMessage && error.message !== expectedMessage) {
      throw new Error(
        `Expected message "${expectedMessage}", received "${error.message}".`
      );
    }

    return error;
  }

  throw new Error(
    `Expected error code ${expectedCode}, but the operation succeeded.`
  );
};

const runConsultationModeTests = async () => {
  try {
    await connectDatabase();

    db = getDatabase();

    const doctors = db.collection(COLLECTIONS.DOCTOR_PROFILES);
    const slots = db.collection(COLLECTIONS.AVAILABILITY_SLOTS);

    // Create an isolated temporary doctor profile.
    const doctorResult = await doctors.insertOne({
      userId: testUserId,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
      consultationModes: ["IN_PERSON"],
      slotWriteVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    doctorId = doctorResult.insertedId;

    const startAt = new Date();

    startAt.setUTCDate(startAt.getUTCDate() + 3);
    startAt.setUTCHours(9, 0, 0, 0);

    const baseSlot = {
      startAt,
      endAt: new Date(startAt.getTime() + 60 * 60 * 1000),
      timeZone: "UTC",
      consultationFee: 500,
      consultationMode: "ONLINE",
    };

    // Unsupported mode must be rejected before any insert.
    await expectSlotError(
      () => createSlot(testUserId, baseSlot),
      "UNSUPPORTED_CONSULTATION_MODE",
      unsupportedModeMessage
    );

    const rejectedCreateCount = await slots.countDocuments({
      doctorId,
    });

    if (rejectedCreateCount !== 0) {
      throw new Error(
        "Unsupported mode create inserted a slot into the database."
      );
    }

    console.log("PASS: Unsupported mode rejected on create");

    // A supported mode must still be accepted.
    const createdSlot = await createSlot(testUserId, {
      ...baseSlot,
      consultationMode: "IN_PERSON",
    });

    if (
      !createdSlot ||
      createdSlot.consultationMode !== "IN_PERSON"
    ) {
      throw new Error(
        "Supported mode was not persisted correctly."
      );
    }

    console.log("PASS: Supported mode accepted on create");

    // Partial updates must validate the mode already stored in the slot.
    await doctors.updateOne(
      { _id: doctorId },
      { $set: { consultationModes: ["ONLINE"] } }
    );

    await expectSlotError(
      () =>
        updateSlot(
          testUserId,
          createdSlot._id.toString(),
          { consultationFee: 750 }
        ),
      "UNSUPPORTED_CONSULTATION_MODE",
      unsupportedModeMessage
    );

    const partiallyUpdatedSlot = await slots.findOne({
      _id: createdSlot._id,
    });

    if (
      !partiallyUpdatedSlot ||
      partiallyUpdatedSlot.consultationFee !== 500 ||
      partiallyUpdatedSlot.consultationMode !== "IN_PERSON"
    ) {
      throw new Error(
        "Partial update changed a slot with an unsupported stored mode."
      );
    }

    console.log(
      "PASS: Unsupported stored mode rejected on partial update"
    );

    await doctors.updateOne(
      { _id: doctorId },
      { $set: { consultationModes: ["IN_PERSON"] } }
    );

    // Updating to an unsupported mode must be rejected.
    await expectSlotError(
      () =>
        updateSlot(
          testUserId,
          createdSlot._id.toString(),
          { consultationMode: "ONLINE" }
        ),
      "UNSUPPORTED_CONSULTATION_MODE",
      unsupportedModeMessage
    );

    const storedSlot = await slots.findOne({
      _id: createdSlot._id,
    });

    if (
      !storedSlot ||
      storedSlot.consultationMode !== "IN_PERSON"
    ) {
      throw new Error(
        "Unsupported mode update changed the stored slot."
      );
    }

    console.log("PASS: Unsupported mode rejected on update");
    console.log("All consultation mode tests passed.");
  } catch (error) {
    console.error(
      "Consultation mode test failed:",
      error.message
    );

    process.exitCode = 1;
  } finally {
    if (db && doctorId) {
      await db
        .collection(COLLECTIONS.AVAILABILITY_SLOTS)
        .deleteMany({ doctorId });

      await db
        .collection(COLLECTIONS.DOCTOR_PROFILES)
        .deleteOne({ _id: doctorId });
    }

    await closeDatabase();
  }
};

runConsultationModeTests();
