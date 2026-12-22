import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

import {
  connectDatabase,
  getDatabase,
  closeDatabase,
} from "../src/config/database.js";

import { COLLECTIONS } from "../src/database/collection-names.js";

import {
  listAvailableSlots,
  listDoctorAvailableSlots,
} from "../src/controllers/slot.controller.js";

const testUserId = `public-doctor-filter-test-${randomUUID()}`;

let db = null;
const doctorIds = [];

const callController = async (handler, req) => {
  let statusCode = 200;
  let body = null;
  let nextError = null;

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };

  await handler(req, res, (error) => {
    nextError = error;
  });

  if (nextError) {
    throw nextError;
  }

  return { statusCode, body };
};

const assert = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const getDateKey = (date) => date.toISOString().slice(0, 10);

const runPublicDoctorFilterTests = async () => {
  try {
    await connectDatabase();

    db = getDatabase();

    const doctors = db.collection(COLLECTIONS.DOCTOR_PROFILES);
    const slots = db.collection(COLLECTIONS.AVAILABILITY_SLOTS);

    const departmentA = new ObjectId();
    const departmentB = new ObjectId();

    const doctorA = await doctors.insertOne({
      userId: `${testUserId}-a`,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
      departmentId: departmentA,
      consultationModes: ["ONLINE"],
      slotWriteVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const doctorB = await doctors.insertOne({
      userId: `${testUserId}-b`,
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
      departmentId: departmentB,
      consultationModes: ["IN_PERSON"],
      slotWriteVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const pendingDoctor = await doctors.insertOne({
      userId: `${testUserId}-pending`,
      verificationStatus: "PENDING",
      accountStatus: "ACTIVE",
      departmentId: departmentA,
      consultationModes: ["ONLINE"],
      slotWriteVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    doctorIds.push(
      doctorA.insertedId,
      doctorB.insertedId,
      pendingDoctor.insertedId
    );

    const startA = new Date();
    startA.setUTCDate(startA.getUTCDate() + 3);
    startA.setUTCHours(9, 0, 0, 0);

    const startB = new Date(startA);
    startB.setUTCDate(startB.getUTCDate() + 1);

    const baseSlot = {
      timeZone: "UTC",
      consultationFee: 500,
      status: "AVAILABLE",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await slots.insertMany([
      {
        ...baseSlot,
        doctorId: doctorA.insertedId,
        dateKey: getDateKey(startA),
        startAt: startA,
        endAt: new Date(startA.getTime() + 60 * 60 * 1000),
        consultationMode: "ONLINE",
      },
      {
        ...baseSlot,
        doctorId: doctorB.insertedId,
        dateKey: getDateKey(startB),
        startAt: startB,
        endAt: new Date(startB.getTime() + 60 * 60 * 1000),
        consultationMode: "IN_PERSON",
      },
      {
        ...baseSlot,
        doctorId: pendingDoctor.insertedId,
        dateKey: getDateKey(startA),
        startAt: startA,
        endAt: new Date(startA.getTime() + 60 * 60 * 1000),
        consultationMode: "ONLINE",
      },
    ]);

    // Valid doctorId is accepted and scoped to that doctor.
    const byDoctor = await callController(listAvailableSlots, {
      query: { doctorId: doctorA.insertedId.toString() },
    });

    assert(
      byDoctor.statusCode === 200,
      `Expected 200 for valid doctorId, received ${byDoctor.statusCode}.`
    );
    assert(
      byDoctor.body.data.slots.length === 1 &&
        byDoctor.body.data.slots[0].doctor._id.equals(
          doctorA.insertedId
        ),
      "doctorId filter did not return only the requested doctor's slot."
    );

    // Invalid doctorId returns 400.
    const invalidDoctor = await callController(listAvailableSlots, {
      query: { doctorId: "not-an-object-id" },
    });

    assert(
      invalidDoctor.statusCode === 400 &&
        invalidDoctor.body.message === "Invalid doctor ID.",
      "Invalid doctorId did not return 400 with the expected message."
    );

    // Existing date filter still works.
    const byDate = await callController(listAvailableSlots, {
      query: { date: getDateKey(startA) },
    });

    assert(
      byDate.statusCode === 200 &&
        byDate.body.data.slots.length === 1 &&
        byDate.body.data.slots[0].doctor._id.equals(
          doctorA.insertedId
        ),
      "date filter did not return the expected slot."
    );

    // Existing departmentId filter still works.
    const byDepartment = await callController(listAvailableSlots, {
      query: { departmentId: departmentB.toString() },
    });

    assert(
      byDepartment.statusCode === 200 &&
        byDepartment.body.data.slots.length === 1 &&
        byDepartment.body.data.slots[0].doctor._id.equals(
          doctorB.insertedId
        ),
      "departmentId filter did not return the expected slot."
    );

    // Existing consultationMode filter still works.
    const byMode = await callController(listAvailableSlots, {
      query: { consultationMode: "IN_PERSON" },
    });

    assert(
      byMode.statusCode === 200 &&
        byMode.body.data.slots.length === 1 &&
        byMode.body.data.slots[0].consultationMode === "IN_PERSON",
      "consultationMode filter did not return the expected slot."
    );

    // Combined doctorId + date + mode filter works.
    const combined = await callController(listAvailableSlots, {
      query: {
        doctorId: doctorA.insertedId.toString(),
        date: getDateKey(startA),
        consultationMode: "ONLINE",
      },
    });

    assert(
      combined.statusCode === 200 &&
        combined.body.data.slots.length === 1 &&
        combined.body.data.pagination.total === 1,
      "Combined doctorId/date/consultationMode filter failed."
    );

    // Pagination metadata is preserved.
    const paginated = await callController(listAvailableSlots, {
      query: { page: "1", limit: "1" },
    });

    assert(
      paginated.statusCode === 200 &&
        paginated.body.data.slots.length === 1 &&
        paginated.body.data.pagination.page === 1 &&
        paginated.body.data.pagination.limit === 1 &&
        paginated.body.data.pagination.total === 2 &&
        paginated.body.data.pagination.totalPages === 2,
      "Pagination metadata was not preserved."
    );

    // Existing doctor-specific route remains functional.
    const doctorRoute = await callController(
      listDoctorAvailableSlots,
      {
        params: { doctorId: doctorA.insertedId.toString() },
        query: {},
      }
    );

    assert(
      doctorRoute.statusCode === 200 &&
        doctorRoute.body.data.slots.length === 1 &&
        doctorRoute.body.data.slots[0].doctor._id.equals(
          doctorA.insertedId
        ),
      "Existing doctor-specific route did not return the expected slot."
    );

    const invalidDoctorRoute = await callController(
      listDoctorAvailableSlots,
      {
        params: { doctorId: "not-an-object-id" },
        query: {},
      }
    );

    assert(
      invalidDoctorRoute.statusCode === 400,
      "Invalid doctor route parameter did not return 400."
    );

    console.log("PASS: Valid doctorId accepted on /available");
    console.log("PASS: Invalid doctorId returns 400");
    console.log("PASS: Existing date filter works");
    console.log("PASS: Existing departmentId filter works");
    console.log("PASS: Existing consultationMode filter works");
    console.log("PASS: Combined filters work");
    console.log("PASS: Pagination metadata preserved");
    console.log("PASS: Existing doctor-specific route works");
    console.log("All public doctor filter tests passed.");
  } catch (error) {
    console.error(
      "Public doctor filter test failed:",
      error.message
    );

    process.exitCode = 1;
  } finally {
    if (db) {
      if (doctorIds.length > 0) {
        await db
          .collection(COLLECTIONS.AVAILABILITY_SLOTS)
          .deleteMany({ doctorId: { $in: doctorIds } });

        await db
          .collection(COLLECTIONS.DOCTOR_PROFILES)
          .deleteMany({ _id: { $in: doctorIds } });
      }
    }

    await closeDatabase();
  }
};

runPublicDoctorFilterTests();
