import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../app.ts";
import { closeAuthDatabase } from "./auth.ts";
import { connectToDatabase, disconnectFromDatabase } from "../config/database.ts";

const isolatedMongoUri = process.env.AUTH_TEST_MONGODB_URI;

const authTestConfigurationIssue =
  isolatedMongoUri === undefined
    ? "Set AUTH_TEST_MONGODB_URI to a dedicated isolated test database"
    : undefined;

test(
  "CORS allows exact configured WEB_ORIGIN allowlist and rejects others, credentials enabled, no wildcard",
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
    const localOrigin = "http://localhost:3000";
    const productionOrigin = "https://feastora-web-alpha.vercel.app";

    try {
      process.env.MONGODB_URI = isolatedMongoUri;
      process.env.BETTER_AUTH_SECRET = randomUUID();
      process.env.BETTER_AUTH_URL = baseURL;
      process.env.WEB_ORIGIN = `${productionOrigin},${localOrigin}`;
      process.env.NODE_ENV = "test";

      await connectToDatabase();

      for (const webOrigin of [localOrigin, productionOrigin]) {
        // Configured origins are allowed with exact echo and credentials
        const allowed = await fetch(`${baseURL}/api/health`, {
          method: "GET",
          headers: { Origin: webOrigin },
        });
        assert.equal(
          allowed.headers.get("access-control-allow-origin"),
          webOrigin,
          `CORS echoes exact configured origin ${webOrigin}`,
        );
        assert.equal(
          allowed.headers.get("access-control-allow-credentials"),
          "true",
          "CORS credentials enabled",
        );

        // Better Auth endpoints receive the same CORS behavior
        const session = await fetch(`${baseURL}/api/auth/get-session`, {
          method: "GET",
          headers: { Origin: webOrigin },
        });
        assert.equal(session.status, 200);
        assert.equal(
          session.headers.get("access-control-allow-origin"),
          webOrigin,
          `Better Auth get-session CORS for ${webOrigin}`,
        );
        assert.equal(
          session.headers.get("access-control-allow-credentials"),
          "true",
        );

        const preflight = await fetch(
          `${baseURL}/api/auth/sign-in/email`,
          {
            method: "OPTIONS",
            headers: {
              Origin: webOrigin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers":
                "content-type,authorization,x-user-agent",
            },
          },
        );
        assert.equal(preflight.status, 204);
        assert.equal(
          preflight.headers.get("access-control-allow-origin"),
          webOrigin,
        );
        assert.equal(
          preflight.headers.get("access-control-allow-credentials"),
          "true",
        );
        assert.match(
          preflight.headers.get("access-control-allow-methods") ?? "",
          /POST/,
        );
      }

      // Non-matching origin is not reflected (no wildcard fallback)
      const foreign = await fetch(`${baseURL}/api/health`, {
        method: "GET",
        headers: { Origin: "https://evil.example" },
      });
      assert.notEqual(
        foreign.headers.get("access-control-allow-origin"),
        "*",
        "No wildcard Access-Control-Allow-Origin",
      );
      assert.notEqual(
        foreign.headers.get("access-control-allow-origin"),
        "https://evil.example",
        "Non-configured origin not allowed",
      );

      // No Origin header still receives a normal response (same-site / non-cors)
      const noOrigin = await fetch(`${baseURL}/api/health`, {
        method: "GET",
      });
      assert.ok(noOrigin.ok, "Requests without Origin still succeed");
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