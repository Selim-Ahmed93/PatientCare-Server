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
  processStripeWebhookEvent,
} from "../src/services/payment-webhook.service.js";

const now = new Date();
const patientId = `payment-test-${randomUUID()}`;

const databaseRecords = [];
const eventIds = [];

let connected = false;

const databaseCollections = {};

const createTestRecord = ({
  name,
  paymentStatus = "PENDING",
  appointmentStatus = "PENDING_PAYMENT",
  slotStatus = "HELD",
  holdExpired = false,
}) => {
  const doctorId = new ObjectId();
  const slotId = new ObjectId();
  const appointmentId = new ObjectId();
  const paymentId = new ObjectId();

  const startAt = new Date(
    Date.UTC(2099, 0, 1, 10, 0)
  );

  const record = {
    name,
    doctorId,
    slotId,
    appointmentId,
    paymentId,
    patientId: `${patientId}-${name}`,
    startAt,
  };

  databaseRecords.push(record);

  return {
    record,

   doctor: {
  _id: doctorId,
  userId: `test-doctor-${randomUUID()}`,
  status: "ACTIVE",
  verificationStatus: "APPROVED",
  slotWriteVersion: 0,
  createdAt: now,
  updatedAt: now,
},

    slot: {
      _id: slotId,
      doctorId,
      dateKey: "2099-01-01",
      timeZone: "UTC",
      startAt,
      endAt: new Date(startAt.getTime() + 30 * 60 * 1000),
      consultationFee: 50,
      consultationMode: "ONLINE",
      status: slotStatus,
      createdAt: now,
      updatedAt: now,
    },

    appointment: {
      _id: appointmentId,
      patientId: record.patientId,
      doctorId,
      slotId,
      appointmentDate: startAt,
      startAt,
      endAt: new Date(startAt.getTime() + 30 * 60 * 1000),
      timeZone: "UTC",
      consultationMode: "ONLINE",
      consultationFee: 50,
      status: appointmentStatus,
      holdExpiresAt: holdExpired
        ? new Date(now.getTime() - 60_000)
        : new Date(now.getTime() + 600_000),
      activePaymentId:
        appointmentStatus === "PENDING_PAYMENT"
          ? paymentId
          : undefined,
      createdAt: now,
      updatedAt: now,
    },

   payment: {
  _id: paymentId,
  appointmentId,
  patientId: record.patientId,
  doctorId,
  amount: 5000,
  currency: "bdt",
  status: paymentStatus,
  provider: "STRIPE",
  createdAt: now,
  updatedAt: now,
  paidAt: null,
},
  };
};

const createStripeSession = (record) => ({
  id: `cs_test_${randomUUID()}`,
  object: "checkout.session",
  mode: "payment",
  payment_status: "paid",
  client_reference_id: record.paymentId.toString(),
  metadata: {
    paymentId: record.paymentId.toString(),
    appointmentId: record.appointmentId.toString(),
    patientId: record.patientId,
  },
  amount_total: 5000,
  currency: "bdt",
  payment_intent: `pi_test_${randomUUID()}`,
});

const createEvent = (type, session, id) => ({
  id,
  object: "event",
  type,
  data: {
    object: session,
  },
});

const insertTestRecords = async (testData) => {
  await databaseCollections.doctors.insertOne(testData.doctor);
  await databaseCollections.slots.insertOne(testData.slot);
  await databaseCollections.appointments.insertOne(
    testData.appointment
  );
  await databaseCollections.payments.insertOne(
    testData.payment
  );
};

const getCurrentRecords = async (record) => {
  const [payment, appointment, slot] = await Promise.all([
    databaseCollections.payments.findOne({
      _id: record.paymentId,
    }),

    databaseCollections.appointments.findOne({
      _id: record.appointmentId,
    }),

    databaseCollections.slots.findOne({
      _id: record.slotId,
    }),
  ]);

  return { payment, appointment, slot };
};

const runTests = async () => {
  try {
    console.log("\nConnecting to MongoDB...");

    await connectDatabase();
    connected = true;

    const database = getDatabase();

    databaseCollections.doctors = database.collection(
      COLLECTIONS.DOCTOR_PROFILES
    );

    databaseCollections.slots = database.collection(
      COLLECTIONS.AVAILABILITY_SLOTS
    );

    databaseCollections.appointments = database.collection(
      COLLECTIONS.APPOINTMENTS
    );

    databaseCollections.payments = database.collection(
      COLLECTIONS.PAYMENTS
    );

    databaseCollections.events = database.collection(
      COLLECTIONS.STRIPE_WEBHOOK_EVENTS
    );

    // Test 1: Unpaid completed event.
    console.log("\nTest 1: Unpaid completed event");

    const unpaid = createTestRecord({
      name: "unpaid",
    });

    await insertTestRecords(unpaid);

    const unpaidSession = createStripeSession(unpaid.record);
    unpaidSession.payment_status = "unpaid";

    const unpaidEventId = `evt_${randomUUID()}`;
    eventIds.push(unpaidEventId);

    await processStripeWebhookEvent(
      createEvent(
        "checkout.session.completed",
        unpaidSession,
        unpaidEventId
      )
    );

    let state = await getCurrentRecords(unpaid.record);

    assert.equal(state.payment.status, "PENDING");
    assert.equal(state.appointment.status, "PENDING_PAYMENT");
    assert.equal(state.slot.status, "HELD");

    console.log("PASS: Unpaid event does not confirm payment.");

    // Test 2: Successful payment.
    console.log("\nTest 2: Successful payment");

    const successful = createTestRecord({
      name: "successful",
    });

    await insertTestRecords(successful);

    const successfulSession = createStripeSession(
      successful.record
    );

    const successfulEventId = `evt_${randomUUID()}`;
    eventIds.push(successfulEventId);

    const successfulEvent = createEvent(
      "checkout.session.completed",
      successfulSession,
      successfulEventId
    );

    await processStripeWebhookEvent(successfulEvent);

    state = await getCurrentRecords(successful.record);

    assert.equal(state.payment.status, "PAID");
    assert.equal(state.appointment.status, "CONFIRMED");
    assert.equal(state.slot.status, "BOOKED");
    assert.equal(state.appointment.activePaymentId, undefined);
    assert.equal(state.appointment.holdExpiresAt, undefined);

    console.log("PASS: Payment, appointment and slot confirmed.");

    // Test 3: Duplicate event.
    console.log("\nTest 3: Duplicate webhook event");

    await processStripeWebhookEvent(successfulEvent);

    state = await getCurrentRecords(successful.record);

    assert.equal(state.payment.status, "PAID");
    assert.equal(state.appointment.status, "CONFIRMED");
    assert.equal(state.slot.status, "BOOKED");

    const duplicateCount =
      await databaseCollections.events.countDocuments({
        eventId: successfulEventId,
      });

    assert.equal(duplicateCount, 1);

    console.log("PASS: Duplicate event processed only once.");

    // Test 4: Late payment requiring reconciliation.
    console.log("\nTest 4: Late payment reconciliation");

    const late = createTestRecord({
      name: "late",
      paymentStatus: "FAILED",
      appointmentStatus: "EXPIRED",
      slotStatus: "AVAILABLE",
      holdExpired: true,
    });

    await insertTestRecords(late);

    const lateSession = createStripeSession(late.record);
    const lateEventId = `evt_${randomUUID()}`;
    eventIds.push(lateEventId);

    await processStripeWebhookEvent(
      createEvent(
        "checkout.session.completed",
        lateSession,
        lateEventId
      )
    );

    state = await getCurrentRecords(late.record);

    assert.equal(state.payment.status, "PAID");
    assert.equal(state.payment.reconciliationRequired, true);
    assert.equal(state.appointment.status, "EXPIRED");
    assert.equal(state.slot.status, "AVAILABLE");

    console.log("PASS: Late payment flagged for reconciliation.");

    // Test 5: Failed checkout session.
    console.log("\nTest 5: Failed checkout session");

    const failed = createTestRecord({
      name: "failed",
    });

    await insertTestRecords(failed);

    const failedSession = createStripeSession(failed.record);
    const failedEventId = `evt_${randomUUID()}`;
    eventIds.push(failedEventId);

    await processStripeWebhookEvent(
      createEvent(
        "checkout.session.async_payment_failed",
        failedSession,
        failedEventId
      )
    );

    state = await getCurrentRecords(failed.record);

    assert.equal(state.payment.status, "FAILED");
    assert.equal(state.appointment.status, "PENDING_PAYMENT");
    assert.equal(state.slot.status, "HELD");
    assert.equal(state.appointment.activePaymentId, undefined);

    console.log("PASS: Failed payment handled correctly.");

    console.log("\nAll payment webhook tests passed.");
  } catch (error) {
    console.error("\nPayment webhook tests FAILED:");
    console.error(error);

    process.exitCode = 1;
  } finally {
    if (connected) {
      console.log("\nCleaning up isolated test records...");

      try {
        const ids = databaseRecords;

        await Promise.all([
          databaseCollections.events?.deleteMany({
            eventId: { $in: eventIds },
          }),

          databaseCollections.payments?.deleteMany({
            _id: { $in: ids.map((record) => record.paymentId) },
          }),

          databaseCollections.appointments?.deleteMany({
            _id: { $in: ids.map((record) => record.appointmentId) },
          }),

          databaseCollections.slots?.deleteMany({
            _id: { $in: ids.map((record) => record.slotId) },
          }),

          databaseCollections.doctors?.deleteMany({
            _id: { $in: ids.map((record) => record.doctorId) },
          }),
        ]);

        console.log("Test records cleaned up.");
      } catch (cleanupError) {
        console.error("Cleanup failed:", cleanupError);
        process.exitCode = 1;
      }

      await closeDatabase();
    }
  }
};

runTests();