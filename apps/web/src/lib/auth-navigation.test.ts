import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveDashboardGuardDecision,
  resolveLoginPageDecision,
} from "./auth-navigation.ts";
import { resolveAuthSessionStatus } from "./auth-session-state.ts";

const APP_ORIGIN = "https://feastora-web-alpha.vercel.app";

test("valid session redirects away from login to the ADMIN dashboard", () => {
  const decision = resolveLoginPageDecision({
    status: "authenticated",
    role: "ADMIN",
    search: "?returnTo=%2Fdashboard",
    configuredAppURL: APP_ORIGIN,
    currentOrigin: APP_ORIGIN,
    isProduction: true,
  });

  assert.deepEqual(decision, {
    action: "redirect",
    href: "/dashboard/admin",
  });
});

test("unauthenticated user remains on login", () => {
  const decision = resolveLoginPageDecision({
    status: "unauthenticated",
    search: "?returnTo=%2Fdashboard",
    configuredAppURL: APP_ORIGIN,
    currentOrigin: APP_ORIGIN,
    isProduction: true,
  });

  assert.deepEqual(decision, { action: "stay" });
});

test("session loading resolves to a redirect once the session arrives", () => {
  const loading = resolveAuthSessionStatus({
    isPending: true,
    hasSession: false,
    hasError: false,
    timedOut: false,
  });
  assert.equal(loading, "loading");
  assert.deepEqual(
    resolveLoginPageDecision({
      status: loading,
      search: "?returnTo=%2Fdashboard",
      configuredAppURL: APP_ORIGIN,
      currentOrigin: APP_ORIGIN,
      isProduction: true,
    }),
    { action: "loading" },
  );

  const authenticated = resolveAuthSessionStatus({
    isPending: false,
    hasSession: true,
    hasError: false,
    timedOut: false,
  });
  assert.deepEqual(
    resolveLoginPageDecision({
      status: authenticated,
      role: "ADMIN",
      search: "?returnTo=%2Fdashboard",
      configuredAppURL: APP_ORIGIN,
      currentOrigin: APP_ORIGIN,
      isProduction: true,
    }),
    { action: "redirect", href: "/dashboard/admin" },
  );
});

test("dashboard refresh with a valid ADMIN session is allowed", () => {
  const decision = resolveDashboardGuardDecision({
    status: "authenticated",
    role: "ADMIN",
    requiredRole: "ADMIN",
    pathname: "/dashboard/admin",
    search: "",
    currentOrigin: APP_ORIGIN,
  });

  assert.deepEqual(decision, { action: "allow" });
});

test("expired or revoked session returns to login with returnTo preserved", () => {
  const decision = resolveDashboardGuardDecision({
    status: "unauthenticated",
    pathname: "/dashboard/admin/bookings",
    search: "?status=pending",
    currentOrigin: APP_ORIGIN,
  });

  assert.equal(decision.action, "redirect");
  if (decision.action !== "redirect") return;
  const url = new URL(decision.href, APP_ORIGIN);
  assert.equal(url.pathname, "/login");
  assert.equal(url.searchParams.get("returnTo"), "/dashboard/admin/bookings?status=pending");
});

test("authenticated user with the wrong role redirects to their own dashboard", () => {
  const decision = resolveDashboardGuardDecision({
    status: "authenticated",
    role: "ADMIN",
    requiredRole: "CUSTOMER",
    pathname: "/dashboard/customer",
    currentOrigin: APP_ORIGIN,
  });

  assert.deepEqual(decision, {
    action: "redirect",
    href: "/dashboard/admin",
  });
});

test("dashboard guard decisions stay stable across session state transitions", () => {
  const location = {
    pathname: "/dashboard/admin/managers",
    search: "?page=2",
    currentOrigin: APP_ORIGIN,
  };

  assert.deepEqual(
    resolveDashboardGuardDecision({ ...location, status: "loading" }),
    { action: "loading" },
  );
  assert.deepEqual(
    resolveDashboardGuardDecision({
      ...location,
      status: "authenticated",
      role: "ADMIN",
      requiredRole: "ADMIN",
    }),
    { action: "allow" },
  );
  assert.equal(
    resolveDashboardGuardDecision({ ...location, status: "unauthenticated" })
      .action,
    "redirect",
  );
});
