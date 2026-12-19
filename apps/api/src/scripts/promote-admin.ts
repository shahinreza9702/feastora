import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";
import type { AuthUserRecord } from "../auth/auth.ts";
import {
  assignInitialAdminRole,
  INITIAL_ADMIN_EMAIL,
} from "./initial-admin-assignment.ts";

async function promoteAdmin(): Promise<void> {
  const email = process.argv[2];
  if (!email || process.argv.length > 3) {
    throw new Error(
      "Provide the configured initial-admin email: npm run auth:promote-admin -- <email>",
    );
  }

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error("MONGODB_URI is required");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    const users = client.db().collection<AuthUserRecord>("user");
    await assignInitialAdminRole(email, {
      async findByEmail(normalizedEmail) {
        const account = await users.findOne(
          { email: normalizedEmail },
          { projection: { role: 1, emailVerified: 1 } },
        );
        return account
          ? {
              id: account._id.toHexString(),
              role: account.role,
              emailVerified: account.emailVerified === true,
            }
          : null;
      },
      async setAdminRole(id) {
        const result = await users.updateOne(
          {
            _id: new ObjectId(id),
            email: INITIAL_ADMIN_EMAIL,
            emailVerified: true,
          },
          { $set: { role: "ADMIN", updatedAt: new Date() } },
        );
        return result.matchedCount === 1;
      },
      async getRole(id) {
        const account = await users.findOne(
          { _id: new ObjectId(id), email: INITIAL_ADMIN_EMAIL },
          { projection: { role: 1 } },
        );
        return account?.role;
      },
    });

    console.log("Initial administrator role verified. Sign in again to refresh access.");
  } finally {
    await client.close();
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
