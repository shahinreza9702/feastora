import "dotenv/config";
import { createServer } from "node:http";
import app from "./app.ts";
import { closeAuthDatabase } from "./auth/auth.ts";
import { connectToDatabase, disconnectFromDatabase } from "./config/database.ts";
import { validateApiEnvironment } from "./config/environment.ts";
import {
  createPaymentReconciliationScheduler,
  type PaymentReconciliationScheduler,
} from "./modules/payments/payment-reconciliation.scheduler.ts";

function configuredPort(): number {
  const value = process.env.PORT?.trim();
  if (!value) return 5000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
}

const server = createServer(app);
let shuttingDown = false;
let port = 5000;
let reconciliationScheduler: PaymentReconciliationScheduler | undefined;

async function stopReconciliationScheduler(): Promise<void> {
  const scheduler = reconciliationScheduler;
  reconciliationScheduler = undefined;
  if (!scheduler) return;
  try {
    await scheduler.stop();
  } catch (error) {
    console.error("Payment reconciliation scheduler shutdown failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    process.exitCode = 1;
  }
}

async function closeDatabases(): Promise<void> {
  const results = await Promise.allSettled([
    closeAuthDatabase(),
    disconnectFromDatabase(),
  ]);
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Database shutdown failed", {
        name:
          result.reason instanceof Error ? result.reason.name : "UnknownError",
      });
      process.exitCode = 1;
    }
  }
}

async function start(): Promise<void> {
  validateApiEnvironment();
  port = configuredPort();
  await connectToDatabase();
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      console.log(`Feastora API listening on port ${port}`);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port);
  });
  reconciliationScheduler = createPaymentReconciliationScheduler();
  reconciliationScheduler?.start();
  server.on("error", (error: Error) => {
    console.error("Feastora API server error", { name: error.name });
    process.exitCode = 1;
    void shutdown("server error");
  });
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down`);
  const forcedClose = setTimeout(() => {
    console.error("API shutdown timed out; closing remaining HTTP connections");
    server.closeAllConnections();
  }, 10_000);
  forcedClose.unref();
  server.close(async (error) => {
    if (error) {
      console.error("HTTP server shutdown failed", { name: error.name });
      process.exitCode = 1;
    }

    try {
      await stopReconciliationScheduler();
      await closeDatabases();
    } finally {
      clearTimeout(forcedClose);
    }
  });
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

start().catch(async (error: unknown) => {
  const reason = error instanceof Error ? error.message : "unknown error";
  const safeReason =
    reason.startsWith("Invalid API environment:") ||
    reason.startsWith("PORT must be")
      ? reason
      : error instanceof Error
        ? `${error.name}; check the configured environment and service connectivity`
        : "unknown error";
  console.error(`Unable to start Feastora API: ${safeReason}`);
  process.exitCode = 1;
  await stopReconciliationScheduler();
  await closeDatabases();
});
