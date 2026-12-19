import "dotenv/config";
import { createServer } from "node:http";
import app from "./app.ts";
import { closeAuthDatabase } from "./auth/auth.ts";
import { connectToDatabase, disconnectFromDatabase } from "./config/database.ts";
import { validateApiEnvironment } from "./config/environment.ts";

const port = Number(process.env.PORT ?? 5000);
const server = createServer(app);

async function start(): Promise<void> {
  validateApiEnvironment();
  await connectToDatabase();
  server.listen(port, () => {
    console.log(`CaterPro API listening on port ${port}`);
  });
}

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received; shutting down`);
  server.close(async (error) => {
    if (error) {
      console.error("HTTP server shutdown failed");
      process.exitCode = 1;
    }

    try {
      await closeAuthDatabase();
    } finally {
      await disconnectFromDatabase();
      process.exit();
    }
  });
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

start().catch((error: unknown) => {
  const reason = error instanceof Error ? error.message : "unknown error";
  const safeReason = reason.replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, "mongodb://[redacted]@");
  console.error(`Unable to start CaterPro API: ${safeReason}`);
  process.exitCode = 1;
});
