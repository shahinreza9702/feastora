import "dotenv/config";
import { connectToDatabase, disconnectFromDatabase } from "../config/database.ts";
import { closeAuthDatabase, getAuth, getAuthDatabase } from "../auth/auth.ts";

async function promoteAdmin(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    throw new Error(
      "Provide the registered account email: npm run auth:promote-admin -- user@example.com",
    );
  }

  await connectToDatabase();
  try {
    await getAuth();
    const result = await getAuthDatabase()
      .collection("user")
      .updateOne(
        { email },
        { $set: { role: "ADMIN", updatedAt: new Date() } },
      );

    if (result.matchedCount === 0) {
      throw new Error("No CaterPro account was found for that email");
    }

    console.log("Administrator role assigned. Sign in again to refresh access.");
  } finally {
    try {
      await closeAuthDatabase();
    } finally {
      await disconnectFromDatabase();
    }
  }
}

void promoteAdmin().catch((error: unknown) => {
  const reason = error instanceof Error ? error.message : "unknown error";
  const safeReason = reason.replace(
    /mongodb(?:\+srv)?:\/\/[^@\s]+@/gi,
    "mongodb://[redacted]@",
  );
  console.error(`Unable to assign administrator role: ${safeReason}`);
  process.exitCode = 1;
});
