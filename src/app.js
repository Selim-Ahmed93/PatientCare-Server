import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { toNodeHandler } from "better-auth/node";
import createAppointmentRoutes from "./routes/appointment.routes.js";
import {
  handleStripeWebhook,
} from "./controllers/payment-webhook.controller.js";

import {
  createAdminAppointmentRoutes,
} from "./routes/admin-appointment.routes.js";

import { env } from "./config/env.js";
import healthRoutes from "./routes/health.routes.js";
import { notFoundHandler } from "./middlewares/not-found.middleware.js";
import createAdminAuditLogRoutes from "./routes/admin-audit-log.routes.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import createAdminDashboardRoutes from "./routes/admin-dashboard.routes.js";
import createAdminPaymentRoutes from "./routes/admin-payment.routes.js";
import createAIRoutes from "./routes/ai.routes.js";
import createAuthRoutes from "./routes/auth.routes.js";
import createDepartmentRoutes from "./routes/department.routes.js";
import createDoctorRoutes from "./routes/doctor.routes.js";
import createSlotRoutes from "./routes/slot.routes.js";
import createPaymentRoutes from "./routes/payment.routes.js";
import createPatientDashboardRoutes from "./routes/patient-dashboard.routes.js";
import createOperatorDashboardRoutes from "./routes/operator-dashboard.routes.js";
import createAdminUserRoutes from "./routes/admin-user.routes.js";
import {
  createAdminDoctorVerificationRoutes,
} from "./routes/admin-doctor-verification.routes.js";

export const createApp = (auth) => {
  const app = express();

  // Security
  app.use(helmet());

  // CORS
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    })
  );

  // Request logging
  if (env.NODE_ENV === "development") {
    app.use(morgan("dev"));
  }

  // BetterAuth handler (must be before body parsers)
  app.all("/api/auth/*splat", toNodeHandler(auth));

  // Stripe webhook must receive the raw request body.
app.post(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook
);

  // Body parsers for application APIs
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  // Root route
  app.get("/", (req, res) => {
    res.status(200).json({
      success: true,
      message: "Welcome to PatientCare API",
    });
  });

  // Health route
  app.use("/api/v1/health", healthRoutes);

  // Authentication and user routes
  app.use("/api/v1/auth", createAuthRoutes(auth));

  // Department management routes
  app.use("/api/v1/departments", createDepartmentRoutes(auth));

  // Doctor management routes
  app.use("/api/v1/doctors", createDoctorRoutes(auth));

  // Slot management routes
  app.use("/api/v1/slots", createSlotRoutes(auth));
  // Appointment management routes
app.use(
  "/api/v1/appointments",
  createAppointmentRoutes(auth)
);

// Admin Appointment routes
app.use(
  "/api/v1/admin/appointments",
  createAdminAppointmentRoutes(auth)
);

// Admin Dashboard routes
app.use(
  "/api/v1/admin",
  createAdminDashboardRoutes(auth)
);
// Admin User Management routes
app.use(
  "/api/v1/admin/users",
  createAdminUserRoutes(auth)
);
// Payment routes
app.use(
  "/api/v1/payments",
  createPaymentRoutes(auth)
);
// Admin Payment Management routes
app.use(
  "/api/v1/admin/payments",
  createAdminPaymentRoutes(auth)
);
  // Admin Doctor Verification routes
  app.use(
    "/api/v1/admin/doctors",
    createAdminDoctorVerificationRoutes(auth)
  );
// Patient Dashboard routes
app.use(
  "/api/v1/patients",
  createPatientDashboardRoutes(auth)
);
// AI Assistant routes
app.use("/api/v1/ai", createAIRoutes(auth));
// Admin Audit Log routes
app.use(
  "/api/v1/admin/audit-logs",
  createAdminAuditLogRoutes(auth)
);

// Operator Dashboard routes
app.use(
  "/api/v1/operators",
  createOperatorDashboardRoutes(auth)
);
  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};