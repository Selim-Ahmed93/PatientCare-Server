import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { stripe } from "../src/config/stripe.js";
import { env } from "../src/config/env.js";

import {
  connectDatabase,
  closeDatabase,
  getDatabase,
} from "../src/config/database.js";

import { COLLECTIONS } from "../src/database/collection-names.js";

const BASE_URL = `http://localhost:${env.PORT || 5000}`;
const WEBHOOK_URL = `${BASE_URL}/api/v1/payments/webhook`;

const eventId = `evt_http_test_${randomUUID()}`;

let connected = false;

const runTests = async () => {
  try {
    assert.ok(stripe, "Stripe is not configured.");

    assert.ok(
      env.STRIPE_WEBHOOK_SECRET,
      "Stripe webhook secret is missing."
    );

    console.log("\nConnecting to MongoDB...");

    await connectDatabase();
    connected = true;

    const database = getDatabase();

    const eventCollection = database.collection(
      COLLECTIONS.STRIPE_WEBHOOK_EVENTS
    );

    // Harmless event: does not modify payment records.
    const event = {
      id: eventId,
      object: "event",
      type: "payment_intent.succeeded",
      api_version: "2026-12-01",
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: `pi_http_test_${randomUUID()}`,
          object: "payment_intent",
        },
      },
      livemode: false,
      pending_webhooks: 1,
      request: {
        id: null,
        idempotency_key: null,
      },
    };

    const payload = JSON.stringify(event);

    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: env.STRIPE_WEBHOOK_SECRET,
    });

    // Test 1: Invalid signature.
    console.log("\nTest 1: Invalid Stripe signature");

    const invalidResponse = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": "invalid_signature",
      },
      body: payload,
    });

    const invalidBody = await invalidResponse.json();

    assert.equal(invalidResponse.status, 400);

    assert.equal(
      invalidBody.message,
      "Invalid Stripe webhook signature."
    );

    console.log("PASS: Invalid signature rejected with HTTP 400.");

    // Test 2: Valid signature.
    console.log("\nTest 2: Valid Stripe signature");

    const validResponse = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": signature,
      },
      body: payload,
    });

    const validBody = await validResponse.json();

    assert.equal(validResponse.status, 200);
    assert.equal(validBody.received, true);

    const storedEvent = await eventCollection.findOne({
      eventId,
    });

    assert.ok(storedEvent);
    assert.equal(storedEvent.processed, true);

    // Correct database field name is eventType.
    assert.equal(storedEvent.eventType, event.type);

    console.log(
      "PASS: Valid signature accepted and event stored as processed."
    );

    // Test 3: Duplicate event.
    console.log("\nTest 3: Duplicate signed event");

    const duplicateResponse = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": signature,
      },
      body: payload,
    });

    const duplicateBody = await duplicateResponse.json();

    assert.equal(duplicateResponse.status, 200);
    assert.equal(duplicateBody.received, true);

    const eventCount = await eventCollection.countDocuments({
      eventId,
    });

    assert.equal(eventCount, 1);

    console.log(
      "PASS: Duplicate event accepted without duplicate record."
    );

    console.log("\nAll signed webhook integration tests passed.");

  } catch (error) {
    console.error("\nSigned webhook tests FAILED:");
    console.error(error);

    process.exitCode = 1;

  } finally {
    if (connected) {
      try {
        await getDatabase()
          .collection(COLLECTIONS.STRIPE_WEBHOOK_EVENTS)
          .deleteOne({ eventId });

        console.log("\nTest webhook event cleaned up.");

      } catch (error) {
        console.error("Test cleanup failed:", error);
        process.exitCode = 1;
      }

      await closeDatabase();
    }
  }
};

runTests();
