export const DEFAULT_WEB_ORIGIN = "http://localhost:3000";

/**
 * Parses a comma-separated origin allowlist.
 * - Trims whitespace and ignores empty entries.
 * - Removes duplicates while preserving order.
 * - Falls back to the local development origin when unset/blank.
 */
export function parseOriginList(
  value: string | undefined,
  fallback: readonly string[] = [DEFAULT_WEB_ORIGIN],
): string[] {
  const source = value?.trim() ? value : fallback.join(",");
  return [
    ...new Set(
      source
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * Returns the explicit web origin allowlist for CORS and Better Auth.
 * Reads WEB_ORIGIN on each call so runtime/test configuration is respected.
 */
export function getAllowedWebOrigins(): string[] {
  return parseOriginList(process.env.WEB_ORIGIN);
}

/**
 * Better Auth trusted origins include the API base URL plus every explicitly
 * allowed web origin. No wildcards or subdomain patterns are used.
 */
export function getTrustedOrigins(baseURL: string): string[] {
  return [...new Set([...getAllowedWebOrigins(), baseURL])];
}

export function isAllowedWebOrigin(
  origin: string,
  allowedOrigins: readonly string[] = getAllowedWebOrigins(),
): boolean {
  return allowedOrigins.includes(origin);
}
