import { randomUUID } from "node:crypto";

import {
  connectDatabase,
  getDatabase,
  closeDatabase,
} from "../src/config/database.js";

import { COLLECTIONS } from "../src/database/collection-names.js";

import { createSlot } from "../src/services/slot.service.js";

const testUserId = `concurrency-test-${randomUUID()}`;

let doctorId = null;
let db = null;

const runConcurrencyTest = async () => {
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
      consultationModes: ["ONLINE"],
      slotWriteVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    doctorId = doctorResult.insertedId;

    console.log("Temporary doctor profile created.");

    // Prepare two overlapping future slots.
    const startAt = new Date();

    startAt.setUTCDate(startAt.getUTCDate() + 2);
    startAt.setUTCHours(10, 0, 0, 0);

    const firstSlot = {
      startAt,
      endAt: new Date(startAt.getTime() + 60 * 60 * 1000),
      timeZone: "UTC",
      consultationFee: 500,
      consultationMode: "ONLINE",
    };

    const secondSlot = {
      startAt: new Date(startAt.getTime() + 30 * 60 * 1000),
      endAt: new Date(startAt.getTime() + 90 * 60 * 1000),
      timeZone: "UTC",
      consultationFee: 500,
      consultationMode: "ONLINE",
    };

    console.log("Starting concurrent slot creation...");

    // Execute both operations simultaneously.
    const results = await Promise.allSettled([
      createSlot(testUserId, firstSlot),
      createSlot(testUserId, secondSlot),
    ]);

    const successful = results.filter(
      (result) => result.status === "fulfilled"
    );

    const failed = results.filter(
      (result) => result.status === "rejected"
    );

    const activeSlots = await slots.countDocuments({
      doctorId,
      status: { $in: ["AVAILABLE", "HELD", "BOOKED"] },
    });

    console.log("Successful operations:", successful.length);
    console.log("Rejected operations:", failed.length);
    console.log("Active slots in database:", activeSlots);

    if (failed.length > 0) {
      console.log(
        "Rejected operation reason:",
        failed[0].reason.message
      );
    }

    if (
      successful.length !== 1 ||
      failed.length !== 1 ||
      activeSlots !== 1
    ) {
      throw new Error(
        "Concurrency test failed: expected exactly one active slot."
      );
    }

    console.log("PASS: Concurrent overlapping slot protection");
    console.log("All concurrency tests passed.");
  } catch (error) {
    console.error("Concurrency test failed:", error.message);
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

runConcurrencyTest();