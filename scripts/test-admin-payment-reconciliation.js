import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

// Use an isolated database before importing database-dependent modules.
process.env.DB_NAME = `pc_recon_${randomUUID().replace(/-/g, "").slice(0, 12)}`;

const {
  connectDatabase,
  getDatabase,
  closeDatabase,
} = await import("../src/config/database.js");

const { COLLECTIONS } = await import(
  "../src/database/collection-names.js"
);

const {
  getAdminPayments,
  getAdminPaymentDetails,
} = await import("../src/services/admin-payment.service.js");

const testPatientId = `reconciliation-test-${randomUUID()}`;

const reconciliationPaymentId = new ObjectId();
const resolvedPaymentId = new ObjectId();
const legacyPaymentId = new ObjectId();

const now = new Date();

const assertError = async (callback, expectedStatusCode) => {
  await assert.rejects(callback, (error) => {
    assert.equal(error.statusCode, expectedStatusCode);
    return true;
  });
};

const run = async () => {
  let connected = false;

  try {
    await connectDatabase();
    connected = true;

    const paymentCollection = getDatabase().collection(
      COLLECTIONS.PAYMENTS
    );

    const testPayments = [
      {
        _id: reconciliationPaymentId,
        appointmentId: new ObjectId(),
        patientId: testPatientId,
        doctorId: new ObjectId(),
        amount: 25000,
        currency: "bdt",
        status: "PAID",
        provider: "STRIPE",
        checkoutSessionId: `${testPatientId}-session-1`,
        paymentIntentId: `${testPatientId}-intent-1`,
        reconciliationRequired: true,
        reconciliationReason:
          "PAYMENT_SUCCEEDED_WITHOUT_APPOINTMENT_CONFIRMATION",
        reconciliationRequiredAt: now,
        createdAt: now,
        updatedAt: now,
        paidAt: now,
      },
      {
        _id: resolvedPaymentId,
        appointmentId: new ObjectId(),
        patientId: testPatientId,
        doctorId: new ObjectId(),
        amount: 30000,
        currency: "bdt",
        status: "REFUNDED",
        provider: "STRIPE",
        checkoutSessionId: `${testPatientId}-session-2`,
        paymentIntentId: `${testPatientId}-intent-2`,
        refundStatus: "SUCCEEDED",
        reconciliationRequired: false,
        reconciliationResolvedAt: now,
        reconciliationResolution: "FULL_REFUND",
        reconciledBy: "test-admin",
        createdAt: now,
        updatedAt: now,
        paidAt: now,
        refundedAt: now,
      },
      {
        _id: legacyPaymentId,
        appointmentId: new ObjectId(),
        patientId: testPatientId,
        doctorId: new ObjectId(),
        amount: 15000,
        currency: "bdt",
        status: "PAID",
        provider: "STRIPE",
        checkoutSessionId: `${testPatientId}-session-3`,
        paymentIntentId: `${testPatientId}-intent-3`,
        createdAt: now,
        updatedAt: now,
        paidAt: now,
      },
    ];

    await paymentCollection.insertMany(testPayments);

    console.log("\n===== ADMIN PAYMENT RECONCILIATION TEST =====");

    // Test 1: Admin payment details expose reconciliation information.
    const details = await getAdminPaymentDetails(
      reconciliationPaymentId.toString()
    );

    assert.equal(details.reconciliationRequired, true);

    assert.equal(
      details.reconciliationReason,
      "PAYMENT_SUCCEEDED_WITHOUT_APPOINTMENT_CONFIRMATION"
    );

    assert.ok(details.reconciliationRequiredAt);

    console.log(
      "PASS: Payment details expose reconciliation information."
    );

    // Test 2: True filter returns unresolved payments.
    const unresolvedResult = await getAdminPayments({
      search: testPatientId,
      reconciliationRequired: "true",
    });

    assert.equal(unresolvedResult.pagination.total, 1);

    assert.equal(
      unresolvedResult.payments[0].id,
      reconciliationPaymentId.toString()
    );

    console.log("PASS: reconciliationRequired=true filter.");

    // Test 3: False filter includes resolved and legacy payments.
    const resolvedResult = await getAdminPayments({
      search: testPatientId,
      reconciliationRequired: "false",
    });

    assert.equal(resolvedResult.pagination.total, 2);

    const resolvedIds = resolvedResult.payments.map(
      (payment) => payment.id
    );

    assert.ok(resolvedIds.includes(resolvedPaymentId.toString()));
    assert.ok(resolvedIds.includes(legacyPaymentId.toString()));

    console.log(
      "PASS: reconciliationRequired=false includes resolved and legacy payments."
    );

    // Test 4: Legacy payment defaults to false in Admin view.
    const legacyDetails = await getAdminPaymentDetails(
      legacyPaymentId.toString()
    );

    assert.equal(legacyDetails.reconciliationRequired, false);

    console.log(
      "PASS: Legacy payments default to reconciliationRequired=false."
    );

    // Test 5: Search, status and reconciliation filters work together.
    const combinedResult = await getAdminPayments({
      search: testPatientId,
      reconciliationRequired: "true",
      status: "PAID",
    });

    assert.equal(combinedResult.pagination.total, 1);

    console.log(
      "PASS: Combined search, status and reconciliation filters."
    );

    // Test 6: Invalid reconciliation filter is rejected.
    await assertError(
      () =>
        getAdminPayments({
          reconciliationRequired: "invalid",
        }),
      400
    );

    console.log("PASS: Invalid reconciliation filter is rejected.");

    // Test 7: Invalid payment ID is rejected.
    await assertError(
      () => getAdminPaymentDetails("invalid-payment-id"),
      400
    );

    console.log("PASS: Invalid payment ID is rejected.");

    console.log("\nALL ADMIN RECONCILIATION TESTS PASSED.");
  } finally {
    if (connected) {
      try {
        await getDatabase().dropDatabase();
      } finally {
        await closeDatabase();
      }
    }
  }
};

run().catch((error) => {
  console.error("\nADMIN RECONCILIATION TEST FAILED:");
  console.error(error);
  process.exitCode = 1;
});