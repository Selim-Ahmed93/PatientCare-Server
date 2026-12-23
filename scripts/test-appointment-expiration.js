import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { randomUUID } from "node:crypto";

import {
  connectDatabase,
  closeDatabase,
  getDatabase,
} from "../src/config/database.js";

import { COLLECTIONS } from "../src/database/collection-names.js";

import {
  expirePendingAppointments,
} from "../src/services/appointment-expiration.service.js";

const now = new Date();
const doctorId = new ObjectId();

const testCases = [
  {
    name: "expired-pending",
    appointmentStatus: "PENDING_PAYMENT",
    slotStatus: "HELD",
    expired: true,
    expectedAppointmentStatus: "EXPIRED",
    expectedSlotStatus: "AVAILABLE",
  },
  {
    name: "unexpired-pending",
    appointmentStatus: "PENDING_PAYMENT",
    slotStatus: "HELD",
    expired: false,
    expectedAppointmentStatus: "PENDING_PAYMENT",
    expectedSlotStatus: "HELD",
  },
  {
    name: "cancelled",
    appointmentStatus: "CANCELLED",
    slotStatus: "AVAILABLE",
    expired: true,
    expectedAppointmentStatus: "CANCELLED",
    expectedSlotStatus: "AVAILABLE",
  },
  {
    name: "confirmed",
    appointmentStatus: "CONFIRMED",
    slotStatus: "BOOKED",
    expired: true,
    expectedAppointmentStatus: "CONFIRMED",
    expectedSlotStatus: "BOOKED",
  },
  {
    name: "completed",
    appointmentStatus: "COMPLETED",
    slotStatus: "BOOKED",
    expired: true,
    expectedAppointmentStatus: "COMPLETED",
    expectedSlotStatus: "BOOKED",
  },
  {
    name: "expired-booked-slot",
    appointmentStatus: "PENDING_PAYMENT",
    slotStatus: "BOOKED",
    expired: true,
    expectedAppointmentStatus: "PENDING_PAYMENT",
    expectedSlotStatus: "BOOKED",
  },
];

const records = testCases.map((testCase, index) => {
  const slotId = new ObjectId();
  const appointmentId = new ObjectId();

  const startAt = new Date(
    Date.UTC(2099, 0, 1, 10, index)
  );

  return {
    ...testCase,
    slotId,
    appointmentId,
    startAt,
    endAt: new Date(startAt.getTime() + 30 * 60 * 1000),
  };
});

let connected = false;

let doctorCollection;
let slotCollection;
let appointmentCollection;

try {
  console.log("\nConnecting to MongoDB...");

  await connectDatabase();
  connected = true;

  const database = getDatabase();

  doctorCollection = database.collection(
    COLLECTIONS.DOCTOR_PROFILES
  );

  slotCollection = database.collection(
    COLLECTIONS.AVAILABILITY_SLOTS
  );

  appointmentCollection = database.collection(
    COLLECTIONS.APPOINTMENTS
  );

  console.log("Creating isolated test records...");

  await doctorCollection.insertOne({
    _id: doctorId,
    userId: `expiration-test-${randomUUID()}`,
    verificationStatus: "SUSPENDED",
    accountStatus: "SUSPENDED",
    slotWriteVersion: 0,
    createdAt: now,
    updatedAt: now,
  });

  await slotCollection.insertMany(
    records.map((record) => ({
      _id: record.slotId,
      doctorId,
      dateKey: "2099-01-01",
      timeZone: "UTC",
      startAt: record.startAt,
      endAt: record.endAt,
      consultationFee: 50,
      consultationMode: "ONLINE",
      status: record.slotStatus,
      createdAt: now,
      updatedAt: now,
    }))
  );

  await appointmentCollection.insertMany(
    records.map((record) => ({
      _id: record.appointmentId,
      patientId: `test-patient-${randomUUID()}`,
      doctorId,
      slotId: record.slotId,
      appointmentDate: record.startAt,
      startAt: record.startAt,
      endAt: record.endAt,
      timeZone: "UTC",
      consultationMode: "ONLINE",
      consultationFee: 50,
      status: record.appointmentStatus,
      holdExpiresAt: record.expired
        ? new Date(now.getTime() - 60_000)
        : new Date(now.getTime() + 60_000),
      cancellationReason: null,
      createdAt: now,
      updatedAt: now,
    }))
  );

  console.log("Running expiration service...\n");

  const stats = await expirePendingAppointments({
    batchSize: 20,
    now,
  });

  console.log("Expiration statistics:", stats);

  // Only two expired PENDING_PAYMENT appointments are candidates.
  assert.equal(stats.scanned, 2);
  assert.equal(stats.expired, 1);
  assert.equal(stats.failed, 1);

  for (const record of records) {
    const appointment = await appointmentCollection.findOne({
      _id: record.appointmentId,
    });

    const slot = await slotCollection.findOne({
      _id: record.slotId,
    });

    assert.equal(
      appointment.status,
      record.expectedAppointmentStatus,
      `${record.name}: unexpected appointment status`
    );

    assert.equal(
      slot.status,
      record.expectedSlotStatus,
      `${record.name}: unexpected slot status`
    );

    console.log(`PASS: ${record.name}`);
  }

  console.log("\nAll appointment expiration tests passed.");
} catch (error) {
  console.error("\nAppointment expiration tests FAILED:");
  console.error(error);
  process.exitCode = 1;
} finally {
  if (connected) {
    console.log("\nCleaning up test records...");

    try {
      if (appointmentCollection) {
        await appointmentCollection.deleteMany({
          _id: { $in: records.map((record) => record.appointmentId) },
        });
      }

      if (slotCollection) {
        await slotCollection.deleteMany({
          _id: { $in: records.map((record) => record.slotId) },
        });
      }

      if (doctorCollection) {
        await doctorCollection.deleteOne({
          _id: doctorId,
        });
      }

      console.log("Test records cleaned up.");
    } catch (cleanupError) {
      console.error("Test cleanup failed:", cleanupError);
      process.exitCode = 1;
    }

    await closeDatabase();
  }
}