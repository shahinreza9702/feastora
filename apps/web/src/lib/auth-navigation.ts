import {
  authRedirectContext,
  authSuccessPath,
  dashboardPathForRole,
  isAppRole,
  loginPathForReturnTo,
  type AppRole,
} from "./auth-redirect.ts";
import type { AuthSessionStatus } from "./auth-session-state.ts";

export type LoginPageDecision =
  | { action: "loading" }
  | { action: "stay" }
  | { action: "error" }
  | { action: "redirect"; href: string };

export function resolveLoginPageDecision(input: {
  status: AuthSessionStatus;
  role?: unknown;
  search?: string;
  configuredAppURL?: string;
  currentOrigin?: string;
  isProduction?: boolean;
}): LoginPageDecision {
  if (input.status === "loading") return { action: "loading" };
  if (input.status === "error") return { action: "error" };
  if (input.status === "unauthenticated") return { action: "stay" };

  const redirect = authRedirectContext(input.search ?? "", {
    configuredAppURL: input.configuredAppURL,
    currentOrigin: input.currentOrigin,
    isProduction: input.isProduction,
  });

  return {
    action: "redirect",
    href: authSuccessPath(input.role, redirect.returnTo, redirect.appOrigin),
  };
}

export type DashboardGuardDecision =
  | { action: "loading" }
  | { action: "error" }
  | { action: "redirect"; href: string }
  | { action: "allow" };

export function resolveDashboardGuardDecision(input: {
  status: AuthSessionStatus;
  role?: unknown;
  requiredRole?: AppRole;
  pathname?: string;
  search?: string;
  currentOrigin?: string;
}): DashboardGuardDecision {
  if (input.status === "loading") return { action: "loading" };
  if (input.status === "error") return { action: "error" };

  const currentOrigin = input.currentOrigin ?? "http://localhost:3000";

  if (input.status === "unauthenticated") {
    const returnTo = `${input.pathname ?? "/dashboard"}${input.search ?? ""}`;
    return {
      action: "redirect",
      href: loginPathForReturnTo(returnTo, currentOrigin),
    };
  }

  if (!isAppRole(input.role)) {
    return { action: "redirect", href: "/unauthorized" };
  }

  if (input.requiredRole && input.role !== input.requiredRole) {
    return {
      action: "redirect",
      href: dashboardPathForRole(input.role),
    };
  }

  return { action: "allow" };
}
