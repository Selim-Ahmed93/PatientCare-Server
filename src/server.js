import { env } from "./config/env.js";

import {
  connectDatabase,
  closeDatabase,
} from "./config/database.js";

import { initializeCollections } from "./database/collections.js";
import { createDatabaseIndexes } from "./database/indexes.js";
import { seedDepartments } from "./database/seeds/departments.seed.js";

import { createAuth } from "./config/auth.js";
import { createApp } from "./app.js";

import {
  startAppointmentExpirationWorker,
  stopAppointmentExpirationWorker,
} from "./workers/appointment-expiration.worker.js";

let server;
let isShuttingDown = false;

const startServer = async () => {
  try {
    // Step 1: Connect to MongoDB
    await connectDatabase();

    // Step 2: Initialize application collections
    await initializeCollections();

    // Step 3: Create application database indexes
    await createDatabaseIndexes();

    // Step 4: Seed initial medical departments
    await seedDepartments();

    // Step 5: Initialize BetterAuth
    const auth = createAuth();

    // Step 6: Create Express application
    const app = createApp(auth);

    // Step 7: Start Express server
    server = app.listen(env.PORT, () => {
      console.log("----------------------------------");
      console.log("PatientCare Backend Started");
      console.log(`Port: ${env.PORT}`);
      console.log(`Environment: ${env.NODE_ENV}`);
      console.log("Database: Connected");
      console.log("Collections: Initialized");
      console.log("Indexes: Initialized");
      console.log("Departments: Seeded");
      console.log("BetterAuth: Initialized");
      console.log("Express: Ready");
      console.log("----------------------------------");

      // Step 8: Start appointment expiration worker
      startAppointmentExpirationWorker();
    });

    server.on("error", (error) => {
      console.error("HTTP server error:", error);
    });
  } catch (error) {
    console.error("Server startup failed:", error);

    await stopAppointmentExpirationWorker().catch(
      (workerError) => {
        console.error(
          "Worker shutdown failed:",
          workerError
        );
      }
    );

    await closeDatabase().catch((closeError) => {
      console.error(
        "Database shutdown failed:",
        closeError
      );
    });

    process.exit(1);
  }
};

// Graceful server shutdown
const shutdown = async (signal) => {
  if (isShuttingDown) return;

  isShuttingDown = true;

  console.log(`${signal} received. Shutting down...`);

  // Stop worker before closing MongoDB.
  await stopAppointmentExpirationWorker().catch(
    (error) => {
      console.error(
        "Worker shutdown failed:",
        error
      );
    }
  );

  if (server) {
    server.close(async (error) => {
      if (error) {
        console.error(
          "HTTP server shutdown failed:",
          error
        );
      }

      await closeDatabase().catch((closeError) => {
        console.error(
          "Database shutdown failed:",
          closeError
        );
      });

      process.exit(error ? 1 : 0);
    });
  } else {
    await closeDatabase().catch((error) => {
      console.error(
        "Database shutdown failed:",
        error
      );
    });

    process.exit(0);
  }
};

// Process termination handlers
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

// Start application
startServer();