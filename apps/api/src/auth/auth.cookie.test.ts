import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../app.ts";
import {
  closeAuthDatabase,
  getAuthDatabase,
  type AuthSessionRecord,
  type AuthUserRecord,
} from "./auth.ts";
import { connectToDatabase, disconnectFromDatabase } from "../config/database.ts";

const isolatedMongoUri = process.env.AUTH_TEST_MONGODB_URI;

interface MongoDatabaseTarget {
  host: string;
  database: string;
}

function getMongoDatabaseTarget(uri: string): MongoDatabaseTarget | null {
  try {
    const parsed = new URL(uri);
    if (
      (parsed.protocol !== "mongodb:" && parsed.protocol !== "mongodb+srv:") ||
      !parsed.host
    ) {
      return null;
    }
    const database = decodeURIComponent(
      parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "",
    );
    if (!database) return null;
    return { host: parsed.host.toLowerCase(), database };
  } catch {
    return null;
  }
}

function isolatedMongoConfigurationIssue(
  testUri: string | undefined,
  applicationUri: string | undefined,
): string | undefined {
  if (!testUri?.trim()) {
    return "Set AUTH_TEST_MONGODB_URI to a dedicated isolated test database";
  }

  const testTarget = getMongoDatabaseTarget(testUri);
  if (!testTarget) {
    return "AUTH_TEST_MONGODB_URI must be a valid MongoDB URI with a database name";
  }
  if (!testTarget.database.endsWith("_test")) {
    return "AUTH_TEST_MONGODB_URI must use a database name ending in _test";
  }

  if (applicationUri?.trim()) {
    const applicationTarget = getMongoDatabaseTarget(applicationUri);
    if (!applicationTarget) {
      return "MONGODB_URI must be valid to verify authentication test isolation";
    }
    if (
      testTarget.host === applicationTarget.host &&
      testTarget.database === applicationTarget.database
    ) {
      return "AUTH_TEST_MONGODB_URI must not target the application database";
    }
  }

  return undefined;
}

const authTestConfigurationIssue = isolatedMongoConfigurationIssue(
  isolatedMongoUri,
  process.env.MONGODB_URI,
);

test(
  "production session cookies use SameSite=None for cross-origin deployments",
  { skip: authTestConfigurationIssue },
  async (context) => {
    if (!isolatedMongoUri || authTestConfigurationIssue) return;

    const oldMongoUri = process.env.MONGODB_URI;
    const oldAuthSecret = process.env.BETTER_AUTH_SECRET;
    const oldAuthURL = process.env.BETTER_AUTH_URL;
    const oldWebOrigin = process.env.WEB_ORIGIN;
    const oldNodeEnv = process.env.NODE_ENV;
    const server = app.listen(0);

    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const address = server.address() as AddressInfo;
    const baseURL = `http://127.0.0.1:${address.port}`;
    const email = `cookie-${randomUUID()}@example.test`;
    const password = `Test-${randomUUID()}aA1!`;

    try {
      process.env.MONGODB_URI = isolatedMongoUri;
      process.env.BETTER_AUTH_SECRET = randomUUID();
      process.env.BETTER_AUTH_URL = baseURL;
      process.env.WEB_ORIGIN = "http://localhost:3000";
      process.env.NODE_ENV = "production";

      await connectToDatabase();

      const response = await fetch(`${baseURL}/api/auth/sign-up/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          name: "Cookie Test",
          email,
          password,
          phone: "+8801711111111",
          address: "12 Test Road, Dhaka",
        }),
      });

      assert.equal(response.status, 200, "sign-up should succeed in production");

      const setCookie = response.headers.getSetCookie().find((cookie) =>
        /^(?:__Secure-)?better-auth\.session_token=/.test(cookie),
      );
      assert.ok(setCookie, "sign-up should issue a session cookie");
      assert.match(
        setCookie,
        /;\s*SameSite=None/i,
        "production session cookies must use SameSite=None",
      );
      assert.match(
        setCookie,
        /;\s*Secure/i,
        "production session cookies must use Secure",
      );
      assert.match(
        setCookie,
        /;\s*HttpOnly/i,
        "session cookies must be HttpOnly",
      );

      const database = getAuthDatabase();
      const users = await database
        .collection<AuthUserRecord>("user")
        .find({ email })
        .project<{ _id: AuthUserRecord["_id"] }>({ _id: 1 })
        .toArray();
      const ids = users.map((user) => user._id);
      if (ids.length > 0) {
        await Promise.all([
          database
            .collection<AuthUserRecord>("user")
            .deleteMany({ _id: { $in: ids } }),
          database
            .collection<AuthSessionRecord>("session")
            .deleteMany({ userId: { $in: ids } }),
          database
            .collection<{ _id: AuthUserRecord["_id"]; userId: AuthUserRecord["_id"] }>("account")
            .deleteMany({ userId: { $in: ids } }),
        ]);
      }
      await database.collection("jwks").deleteMany({});
    } finally {
      try {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
        });
      } finally {
        try {
          await closeAuthDatabase();
        } finally {
          await disconnectFromDatabase();
          restoreEnvironment("MONGODB_URI", oldMongoUri);
          restoreEnvironment("BETTER_AUTH_SECRET", oldAuthSecret);
          restoreEnvironment("BETTER_AUTH_URL", oldAuthURL);
          restoreEnvironment("WEB_ORIGIN", oldWebOrigin);
          restoreEnvironment("NODE_ENV", oldNodeEnv);
        }
      }
    }
  },
);

function restoreEnvironment(
  key: string,
  value: string | undefined,
): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}