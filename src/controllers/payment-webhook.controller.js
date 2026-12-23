import { stripe } from "../config/stripe.js";
import { env } from "../config/env.js";

import {
  processStripeWebhookEvent,
} from "../services/payment-webhook.service.js";

export const handleStripeWebhook = async (req, res) => {
  if (!stripe || !env.STRIPE_WEBHOOK_SECRET) {
    return res.status(503).json({
      success: false,
      message: "Stripe webhook is not configured.",
    });
  }

  const signature = req.headers["stripe-signature"];

  if (!signature || !Buffer.isBuffer(req.body)) {
    return res.status(400).json({
      success: false,
      message: "Invalid webhook request.",
    });
  }

  let stripeEvent;

  try {
    stripeEvent = stripe.webhooks.constructEvent(
      req.body,
      signature,
      env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    console.error(
      "Stripe webhook signature verification failed:",
      error.message
    );

    return res.status(400).json({
      success: false,
      message: "Invalid Stripe webhook signature.",
    });
  }

  try {
    await processStripeWebhookEvent(stripeEvent);

    return res.status(200).json({
      received: true,
    });
  } catch (error) {
    console.error(
      "Stripe webhook processing failed:",
      error.message
    );

    // 500 tells Stripe to retry the event.
    return res.status(500).json({
      success: false,
      message: "Webhook processing failed.",
    });
  }
};