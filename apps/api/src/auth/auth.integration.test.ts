import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { decodeJwt } from "jose";
import { ObjectId } from "mongodb";
import app from "../app.ts";
import {
  closeAuthDatabase,
  getAuthDatabase,
  isGoogleOAuthConfigured,
  type AuthSessionRecord,
  type AuthUserRecord,
} from "./auth.ts";
import { connectToDatabase, disconnectFromDatabase } from "../config/database.ts";
import { validateApiEnvironment } from "../config/environment.ts";

const isolatedMongoUri = process.env.AUTH_TEST_MONGODB_URI;

interface AuthUser {
  id: string;
  email: string;
  role: string;
}

interface AuthResponse {
  user?: AuthUser;
  data?: { user?: AuthUser };
}

function getUser(result: AuthResponse): AuthUser {
  const user = result.user ?? result.data?.user;
  assert.ok(user?.id, "Better Auth response should include a user ID");
  return user;
}

test("Google OAuth requires both provider credentials", () => {
  const oldClientId = process.env.GOOGLE_CLIENT_ID;
  const oldClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  try {
    process.env.GOOGLE_CLIENT_ID = `test-${randomUUID()}`;
    delete process.env.GOOGLE_CLIENT_SECRET;
    assert.equal(isGoogleOAuthConfigured(), false);

    process.env.GOOGLE_CLIENT_SECRET = randomBytes(32).toString("base64url");
    assert.equal(isGoogleOAuthConfigured(), true);
    process.env.GOOGLE_CLIENT_ID = " ";
    assert.equal(isGoogleOAuthConfigured(), false);
  } finally {
    restoreEnvironment("GOOGLE_CLIENT_ID", oldClientId);
    restoreEnvironment("GOOGLE_CLIENT_SECRET", oldClientSecret);
  }
});

test("API core configuration does not require optional Google credentials", () => {
  const keys = [
    "MONGODB_URI",
    "BETTER_AUTH_SECRET",
    "BETTER_AUTH_URL",
    "WEB_ORIGIN",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "NODE_ENV",
  ] as const;
  const previous = new Map(
    keys.map((key) => [key, process.env[key]] as const),
  );
  try {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/caterpro_test";
    process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64url");
    process.env.BETTER_AUTH_URL = "http://localhost:5000";
    process.env.WEB_ORIGIN = "http://localhost:3000";
    process.env.NODE_ENV = "test";
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    assert.doesNotThrow(validateApiEnvironment);
  } finally {
    for (const [key, value] of previous) {
      restoreEnvironment(key, value);
    }
  }
});

test("production auth origins reject localhost and plain HTTP", () => {
  const keys = [
    "MONGODB_URI",
    "BETTER_AUTH_SECRET",
    "BETTER_AUTH_URL",
    "WEB_ORIGIN",
    "NODE_ENV",
  ] as const;
  const previous = new Map(
    keys.map((key) => [key, process.env[key]] as const),
  );
  try {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/caterpro_test";
    process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64url");
    process.env.BETTER_AUTH_URL = "http://localhost:5000";
    process.env.WEB_ORIGIN = "http://localhost:3000";
    process.env.NODE_ENV = "production";
    assert.throws(validateApiEnvironment, /public HTTPS origin/);
  } finally {
    for (const [key, value] of previous) {
      restoreEnvironment(key, value);
    }
  }
});

test("API startup reports missing required environment variable names", () => {
  const keys = ["MONGODB_URI", "BETTER_AUTH_SECRET", "NODE_ENV"] as const;
  const previous = new Map(
    keys.map((key) => [key, process.env[key]] as const),
  );
  try {
    delete process.env.MONGODB_URI;
    delete process.env.BETTER_AUTH_SECRET;
    process.env.NODE_ENV = "test";
    assert.throws(
      validateApiEnvironment,
      /MONGODB_URI is required; BETTER_AUTH_SECRET must be set/,
    );
  } finally {
    for (const [key, value] of previous) {
      restoreEnvironment(key, value);
    }
  }
});

test(
  "email auth, JWT verification, role protection, role changes, and logout",
  { skip: !isolatedMongoUri && "Set AUTH_TEST_MONGODB_URI to an isolated test database" },
  async (context) => {
    if (!isolatedMongoUri) return;

    const databaseName = decodeURIComponent(
      new URL(isolatedMongoUri).pathname.replace(/^\/+/, "").split("/")[0] ?? "",
    );
    assert.ok(
      databaseName.endsWith("_test"),
      "AUTH_TEST_MONGODB_URI must use a dedicated database ending in _test",
    );

    const emails = [
      `auth-${randomUUID()}@example.test`,
      `manager-${randomUUID()}@example.test`,
      `weak-${randomUUID()}@example.test`,
    ];
    const testPassword =
      `Test-${randomBytes(24).toString("base64url")}aA1!`;
    const weakPassword = `lower-${randomBytes(18).toString("hex")}`;
    const invalidPassword = randomBytes(32).toString("base64url");
    const oldMongoUri = process.env.MONGODB_URI;
    const oldAuthSecret = process.env.BETTER_AUTH_SECRET;
    const oldAuthURL = process.env.BETTER_AUTH_URL;
    const oldWebOrigin = process.env.WEB_ORIGIN;
    const server = app.listen(0);

    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const address = server.address() as AddressInfo;
    const baseURL = `http://127.0.0.1:${address.port}`;
    process.env.MONGODB_URI = isolatedMongoUri;
    process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64url");
    process.env.BETTER_AUTH_URL = baseURL;
    process.env.WEB_ORIGIN = "http://localhost:3000";

    context.after(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });

      try {
        const users = await getAuthDatabase()
          .collection<AuthUserRecord>("user")
          .find({ email: { $in: emails } })
          .project<{ _id: ObjectId }>({ _id: 1 })
          .toArray();
        const ids = users.map((user) => user._id);
        if (ids.length > 0) {
          await Promise.all([
            getAuthDatabase()
              .collection<AuthUserRecord>("user")
              .deleteMany({ _id: { $in: ids } }),
            getAuthDatabase()
              .collection<AuthSessionRecord>("session")
              .deleteMany({ userId: { $in: ids } }),
            getAuthDatabase()
              .collection<{ _id: ObjectId; userId: ObjectId }>("account")
              .deleteMany({ userId: { $in: ids } }),
          ]);
        }
      } finally {
        try {
          await closeAuthDatabase();
        } finally {
          await disconnectFromDatabase();
          restoreEnvironment("MONGODB_URI", oldMongoUri);
          restoreEnvironment("BETTER_AUTH_SECRET", oldAuthSecret);
          restoreEnvironment("BETTER_AUTH_URL", oldAuthURL);
          restoreEnvironment("WEB_ORIGIN", oldWebOrigin);
        }
      }
    });

    await connectToDatabase();

    async function request(
      path: string,
      options: {
        method?: string;
        body?: unknown;
        cookie?: string;
        token?: string;
      } = {},
    ): Promise<Response> {
      const headers = new Headers({ Origin: "http://localhost:3000" });
      if (options.body !== undefined) headers.set("Content-Type", "application/json");
      if (options.cookie) headers.set("Cookie", options.cookie);
      if (options.token) headers.set("Authorization", `Bearer ${options.token}`);

      return fetch(`${baseURL}${path}`, {
        method: options.method ?? (options.body === undefined ? "GET" : "POST"),
        headers,
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
      });
    }

    function sessionCookie(response: Response): string {
      const cookies = response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .filter((cookie) =>
          /^(?:__Secure-)?better-auth\.session_token=/.test(cookie),
        );
      assert.ok(cookies.length > 0, "Sign-in should issue a session cookie");
      return cookies.join("; ");
    }

    const weakSignup = await request("/api/auth/sign-up/email", {
      body: {
        name: "Weak Password",
        email: emails[2],
        password: weakPassword,
      },
    });
    assert.equal(weakSignup.ok, false, "weak passwords must be rejected");

    const signup = await request("/api/auth/sign-up/email", {
      body: {
        name: "Auth Test",
        email: emails[0],
        password: testPassword,
        role: "ADMIN",
      },
    });
    assert.equal(signup.status, 200);
    const signupResult = (await signup.json()) as AuthResponse;
    const customer = getUser(signupResult);
    assert.equal(customer.role, "CUSTOMER", "public signup cannot set a role");
    const customerCookie = sessionCookie(signup);

    const duplicateSignup = await request("/api/auth/sign-up/email", {
      body: {
        name: "Duplicate User",
        email: emails[0],
        password: testPassword,
      },
    });
    assert.equal(duplicateSignup.ok, false, "duplicate accounts must be rejected");

    const invalidLogin = await request("/api/auth/sign-in/email", {
      body: { email: emails[0], password: invalidPassword },
    });
    assert.equal(invalidLogin.ok, false, "invalid credentials must be rejected");

    const customerTokenResponse = await request("/api/auth/token", {
      cookie: customerCookie,
    });
    assert.equal(customerTokenResponse.status, 200);
    const customerToken = (
      (await customerTokenResponse.json()) as { token: string }
    ).token;
    const claims = decodeJwt(customerToken);
    assert.equal(claims.sub, customer.id);
    assert.equal(claims.role, "CUSTOMER");
    assert.equal(typeof claims.sid, "string");

    assert.equal((await request("/api/me")).status, 401);
    assert.equal(
      (await request("/api/me", { token: "not.a.jwt" })).status,
      401,
    );
    assert.equal(
      (await request("/api/me", { token: customerToken })).status,
      200,
    );
    assert.equal(
      (await request("/api/customer/me", { token: customerToken })).status,
      200,
    );
    assert.equal(
      (await request("/api/manager/me", { token: customerToken })).status,
      403,
    );
    assert.equal(
      (await request("/api/admin/me", { token: customerToken })).status,
      403,
    );
    assert.equal(
      (
        await request(`/api/admin/users/${customer.id}/role`, {
          method: "PATCH",
          body: { role: "ADMIN" },
          token: customerToken,
        })
      ).status,
      403,
    );

    const managerSignup = await request("/api/auth/sign-up/email", {
      body: {
        name: "Manager Test",
        email: emails[1],
        password: testPassword,
      },
    });
    assert.equal(managerSignup.status, 200);
    const manager = getUser((await managerSignup.json()) as AuthResponse);
    const managerCookie = sessionCookie(managerSignup);

    await getAuthDatabase()
      .collection<AuthUserRecord>("user")
      .updateOne(
        { _id: new ObjectId(customer.id) },
        { $set: { role: "ADMIN" } },
      );
    const adminTokenResponse = await request("/api/auth/token", {
      cookie: customerCookie,
    });
    assert.equal(adminTokenResponse.status, 200);
    const adminToken = (
      (await adminTokenResponse.json()) as { token: string }
    ).token;
    assert.equal(
      (await request("/api/admin/me", { token: adminToken })).status,
      200,
    );

    const assignManager = await request(
      `/api/admin/users/${manager.id}/role`,
      {
        method: "PATCH",
        body: { role: "MANAGER" },
        token: adminToken,
      },
    );
    assert.equal(assignManager.status, 200);

    const managerTokenResponse = await request("/api/auth/token", {
      cookie: managerCookie,
    });
    assert.equal(managerTokenResponse.status, 200);
    const managerToken = (
      (await managerTokenResponse.json()) as { token: string }
    ).token;
    assert.equal(
      (await request("/api/manager/me", { token: managerToken })).status,
      200,
    );
    assert.equal(
      (await request("/api/admin/me", { token: managerToken })).status,
      403,
    );
    assert.equal(
      (
        await request(`/api/admin/users/${customer.id}/role`, {
          method: "PATCH",
          body: { role: "ADMIN" },
          token: managerToken,
        })
      ).status,
      403,
    );

    const invalidRole = await request(`/api/admin/users/${manager.id}/role`, {
      method: "PATCH",
      body: { role: "SUPER_ADMIN" },
      token: adminToken,
    });
    assert.equal(invalidRole.status, 400);

    const logout = await request("/api/auth/sign-out", {
      method: "POST",
      cookie: managerCookie,
    });
    assert.equal(logout.status, 200);
    assert.equal(
      (await request("/api/me", { token: managerToken })).status,
      401,
      "logging out must revoke already-issued API tokens",
    );
  },
);

function restoreEnvironment(
  key: string,
  value: string | undefined,
): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
