import assert from "node:assert/strict";
import test from "node:test";
import {
  authRedirectContext,
  authSuccessPath,
  resolveAppOrigin,
  resolveInternalReturnPath,
} from "./auth-redirect.ts";

test("production redirects never use localhost and prefer the configured origin", () => {
  const appOrigin = resolveAppOrigin({
    configuredAppURL: "http://localhost:3000",
    currentOrigin: "https://feastora.example",
    isProduction: true,
  });
  const redirect = authRedirectContext("?returnTo=%2Fdashboard%2Fcustomer", {
    configuredAppURL: "https://feastora.example",
    currentOrigin: "https://feastora.example",
    isProduction: true,
  });

  assert.equal(appOrigin, "https://feastora.example");
  assert.equal(redirect.callbackURL, "https://feastora.example/dashboard/customer");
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
    const origin = "https://feastora.example";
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
    authSuccessPath("CUSTOMER", undefined, "https://feastora.example"),
    "/dashboard/customer",
  );
  assert.equal(
    authSuccessPath("MANAGER", undefined, "https://feastora.example"),
    "/dashboard/manager",
  );
  assert.equal(
    authSuccessPath("ADMIN", undefined, "https://feastora.example"),
    "/dashboard/admin",
  );
  assert.equal(
    authSuccessPath("CUSTOMER", "https://evil.example", "https://feastora.example"),
    "/dashboard/customer",
  );
  assert.equal(
    authSuccessPath("ADMIN", "/dashboard", "https://feastora.example"),
    "/dashboard/admin",
    "generic dashboard returnTo resolves to the role dashboard",
  );
  assert.equal(
    authSuccessPath(
      "ADMIN",
      "/dashboard/admin/bookings",
      "https://feastora.example",
    ),
    "/dashboard/admin/bookings",
    "specific role paths are preserved",
  );
});

test("production login redirect uses actual Vercel domains", () => {
  const redirect = authRedirectContext("?returnTo=%2Fdashboard", {
    configuredAppURL: "https://feastora-web-alpha.vercel.app",
    currentOrigin: "https://feastora-web-alpha.vercel.app",
    isProduction: true,
  });

  assert.equal(redirect.appOrigin, "https://feastora-web-alpha.vercel.app");
  assert.equal(redirect.returnTo, "/dashboard");
  assert.equal(
    redirect.callbackURL,
    "https://feastora-web-alpha.vercel.app/dashboard",
  );
});

test("production login redirect falls back to current origin when configured origin is loopback", () => {
  const redirect = authRedirectContext("?returnTo=%2Fdashboard%2Fmanager", {
    configuredAppURL: "http://localhost:3000",
    currentOrigin: "https://feastora-web-alpha.vercel.app",
    isProduction: true,
  });

  assert.equal(redirect.appOrigin, "https://feastora-web-alpha.vercel.app");
  assert.equal(redirect.returnTo, "/dashboard/manager");
});

test("production login redirect rejects open-redirect returnTo targets", () => {
  const redirect = authRedirectContext("?returnTo=https://evil.example/steal", {
    configuredAppURL: "https://feastora-web-alpha.vercel.app",
    currentOrigin: "https://feastora-web-alpha.vercel.app",
    isProduction: true,
  });

  assert.equal(redirect.returnTo, undefined);
  assert.equal(
    redirect.callbackURL,
    "https://feastora-web-alpha.vercel.app/dashboard",
  );
});
