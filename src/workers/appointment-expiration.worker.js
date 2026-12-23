import {
  expirePendingAppointments,
} from "../services/appointment-expiration.service.js";

const INTERVAL_MS = 60 * 1000;
const BATCH_SIZE = 100;

let timer = null;
let inFlight = null;

// Prevent overlapping executions inside the same process.
const runSweep = async () => {
  if (inFlight) {
    return inFlight;
  }

  inFlight = (async () => {
    try {
      const stats = await expirePendingAppointments({
        batchSize: BATCH_SIZE,
      });

      if (stats.scanned > 0) {
        console.log(
          "[Appointment Expiration]",
          JSON.stringify(stats)
        );
      }

      if (stats.failed > 0) {
        console.error(
          `[Appointment Expiration] ${stats.failed} appointment(s) failed.`
        );
      }

      return stats;
    } catch (error) {
      console.error(
        "[Appointment Expiration] Sweep failed:",
        error
      );

      return null;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
};

// Start the periodic expiration worker.
export const startAppointmentExpirationWorker = () => {
  if (timer) {
    return;
  }

  console.log(
    "[Appointment Expiration] Worker started. Interval: 60 seconds."
  );

  // Run once immediately after startup.
  void runSweep();

  timer = setInterval(() => {
    void runSweep();
  }, INTERVAL_MS);

  timer.unref();
};

// Stop scheduling and wait for an active sweep to finish.
export const stopAppointmentExpirationWorker = async () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }

  if (inFlight) {
    await inFlight;
  }

  console.log(
    "[Appointment Expiration] Worker stopped."
  );
};