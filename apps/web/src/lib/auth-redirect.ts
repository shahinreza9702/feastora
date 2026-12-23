export type AppRole = "CUSTOMER" | "MANAGER" | "ADMIN";

export interface AuthRedirectEnvironment {
  configuredAppURL?: string;
  currentOrigin?: string;
  isProduction?: boolean;
}

export interface AuthRedirectContext {
  appOrigin: string;
  returnTo?: string;
  callbackURL: string;
}

function parseOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

function isLoopbackOrigin(origin: string): boolean {
  const hostname = new URL(origin).hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "0.0.0.0" ||
    hostname.startsWith("127.") ||
    hostname === "::1"
  );
}

export function resolveAppOrigin(
  environment: AuthRedirectEnvironment,
): string {
  const currentOrigin = parseOrigin(environment.currentOrigin);
  const configuredOrigin = parseOrigin(environment.configuredAppURL);
  if (environment.isProduction) {
    if (configuredOrigin && !isLoopbackOrigin(configuredOrigin)) {
      return configuredOrigin;
    }
    if (currentOrigin && !isLoopbackOrigin(currentOrigin)) return currentOrigin;
    throw new Error("A public production web origin could not be resolved");
  }
  return currentOrigin ?? configuredOrigin ?? "http://localhost:3000";
}

export function resolveInternalReturnPath(
  candidate: string | null | undefined,
  appOrigin: string,
): string | undefined {
  if (!candidate) return undefined;
  const value = candidate.trim();
  if (
    !value ||
    /[\u0000-\u001f\u007f\\]/.test(value) ||
    value.startsWith("//")
  ) {
    return undefined;
  }

  const normalizedOrigin = parseOrigin(appOrigin);
  if (!normalizedOrigin) return undefined;

  let url: URL;
  try {
    url = value.startsWith("/")
      ? new URL(value, normalizedOrigin)
      : new URL(value);
  } catch {
    return undefined;
  }
  if (
    url.origin !== normalizedOrigin ||
    url.username ||
    url.password ||
    url.pathname === "/login" ||
    url.pathname === "/register" ||
    url.pathname.startsWith("/api/auth")
  ) {
    return undefined;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return undefined;
  }
  if (decodedPath.startsWith("//") || decodedPath.includes("\\")) {
    return undefined;
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

export function authRedirectContext(
  search: string,
  environment: AuthRedirectEnvironment,
): AuthRedirectContext {
  const appOrigin = resolveAppOrigin(environment);
  const parameters = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const candidate =
    parameters.get("returnTo") ?? parameters.get("callbackURL");
  const returnTo = resolveInternalReturnPath(candidate, appOrigin);
  return {
    appOrigin,
    returnTo,
    callbackURL: new URL(returnTo ?? "/dashboard", appOrigin).toString(),
  };
}

export function dashboardPathForRole(role: unknown): string {
  switch (role) {
    case "CUSTOMER":
      return "/dashboard/customer";
    case "MANAGER":
      return "/dashboard/manager";
    case "ADMIN":
      return "/dashboard/admin";
    default:
      return "/unauthorized";
  }
}

export function isAppRole(value: unknown): value is AppRole {
  return value === "CUSTOMER" || value === "MANAGER" || value === "ADMIN";
}

export function authSuccessPath(
  role: unknown,
  returnTo: string | undefined,
  appOrigin: string,
): string {
  const roleDashboard = dashboardPathForRole(role);
  const safeReturnTo = resolveInternalReturnPath(returnTo, appOrigin);
  if (!safeReturnTo) return roleDashboard;

  const url = new URL(safeReturnTo, appOrigin);
  if (url.pathname === "/dashboard" || url.pathname === "/dashboard/") {
    return roleDashboard;
  }

  return safeReturnTo;
}

export function loginPathForReturnTo(
  returnTo: string,
  appOrigin: string,
): string {
  const safeReturnTo = resolveInternalReturnPath(returnTo, appOrigin);
  if (!safeReturnTo) return "/login";
  const parameters = new URLSearchParams({ returnTo: safeReturnTo });
  return `/login?${parameters.toString()}`;
}
