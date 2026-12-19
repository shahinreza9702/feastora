import assert from "node:assert/strict";
import test from "node:test";
import {
  authRedirectContext,
  authSuccessPath,
  resolveAppOrigin,
  resolveInternalReturnPath,
} from "./auth-redirect";

test("production redirects never use localhost and prefer the configured origin", () => {
  const appOrigin = resolveAppOrigin({
    configuredAppURL: "http://localhost:3000",
    currentOrigin: "https://caterpro.example",
    isProduction: true,
  });
  const redirect = authRedirectContext("?returnTo=%2Fdashboard%2Fcustomer", {
    configuredAppURL: "https://caterpro.example",
    currentOrigin: "https://caterpro.example",
    isProduction: true,
  });

  assert.equal(appOrigin, "https://caterpro.example");
  assert.equal(redirect.callbackURL, "https://caterpro.example/dashboard/customer");
  assert.throws(() =>
    resolveAppOrigin({
      configuredAppURL: "http://localhost:3000",
      currentOrigin: "http://localhost:3000",
      isProduction: true,
    }),
  );
});

test("development uses the current local origin", () => {
  assert.equal(
    resolveAppOrigin({
      configuredAppURL: "http://localhost:3000",
      currentOrigin: "http://localhost:3100",
      isProduction: false,
    }),
    "http://localhost:3100",
  );
});

test("valid internal return URLs are preserved and external URLs are rejected", () => {
  const origin = "https://caterpro.example";
  assert.equal(
    resolveInternalReturnPath("/dashboard/customer/bookings?status=pending", origin),
    "/dashboard/customer/bookings?status=pending",
  );
  assert.equal(
    resolveInternalReturnPath("https://evil.example/steal", origin),
    undefined,
  );
  assert.equal(resolveInternalReturnPath("//evil.example/path", origin), undefined);
  assert.equal(resolveInternalReturnPath("/login", origin), undefined);
});

test("successful authentication uses safe return paths or the role dashboard", () => {
  assert.equal(
    authSuccessPath("CUSTOMER", undefined, "https://caterpro.example"),
    "/dashboard/customer",
  );
  assert.equal(
    authSuccessPath("MANAGER", undefined, "https://caterpro.example"),
    "/dashboard/manager",
  );
  assert.equal(
    authSuccessPath("ADMIN", undefined, "https://caterpro.example"),
    "/dashboard/admin",
  );
  assert.equal(
    authSuccessPath("CUSTOMER", "https://evil.example", "https://caterpro.example"),
    "/dashboard/customer",
  );
});
