function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin === value
    );
  } catch {
    return false;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "0.0.0.0" ||
    normalized === "::" ||
    normalized === "::1" ||
    normalized.startsWith("127.") ||
    normalized.startsWith("::ffff:127.")
  );
}

type TlsCheckResult =
  | { tlsEnabled: true }
  | { tlsEnabled: false }
  | { error: string };

function isMongoUriTlsEnabled(uri: string): TlsCheckResult {
  const trimmed = uri.trim();
  if (!trimmed) {
    return { error: "MONGODB_URI is required" };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { error: "Invalid MongoDB connection string" };
  }

  const scheme = url.protocol.toLowerCase();
  const isSRV = scheme === "mongodb+srv:";
  const isStandard = scheme === "mongodb:";
  if (!isSRV && !isStandard) {
    return { error: "Invalid MongoDB connection string scheme" };
  }

  if (!url.hostname) {
    return { error: "MongoDB connection string requires a host" };
  }

  const tlsValues: string[] = [];
  for (const key of url.searchParams.keys()) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === "tls" || lowerKey === "ssl") {
      const value = url.searchParams.get(key);
      if (value !== null) {
        tlsValues.push(value);
      }
    }
  }

  if (tlsValues.length === 0) {
    return { tlsEnabled: isSRV };
  }

  const booleans: boolean[] = [];
  for (const value of tlsValues) {
    const lower = value.toLowerCase();
    if (lower === "true") {
      booleans.push(true);
    } else if (lower === "false") {
      booleans.push(false);
    } else {
      return { error: 'tls/ssl must be "true" or "false"' };
    }
  }

  const unique = new Set(booleans);
  if (unique.size !== 1) {
    return { error: 'All values of tls/ssl must be the same' };
  }

  return { tlsEnabled: booleans[0]! };
}

export { isMongoUriTlsEnabled };

export function isSecureProductionOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    const isOrigin = url.origin === value || `${url.origin}/` === value;
    return (
      isOrigin &&
      url.protocol === "https:" &&
      !isLoopbackHostname(url.hostname)
    );
  } catch {
    return false;
  }
}

export function validateApiEnvironment(): void {
  const errors: string[] = [];
  const mongoURI = process.env.MONGODB_URI?.trim();
  const authSecret = process.env.BETTER_AUTH_SECRET;
  const authURL = process.env.BETTER_AUTH_URL?.trim();
  const webOrigin = process.env.WEB_ORIGIN?.trim();

  if (!mongoURI) errors.push("MONGODB_URI is required");
  if (!authSecret || authSecret.length < 32) {
    errors.push("BETTER_AUTH_SECRET must be set to at least 32 characters");
  }

  if (process.env.NODE_ENV === "production") {
    if (!authURL) errors.push("BETTER_AUTH_URL is required in production");
    if (!webOrigin) errors.push("WEB_ORIGIN is required in production");

    if (mongoURI) {
      const tlsCheck = isMongoUriTlsEnabled(mongoURI);
      if ("error" in tlsCheck) {
        errors.push(`MONGODB_URI: ${tlsCheck.error}`);
      } else if (!tlsCheck.tlsEnabled) {
        errors.push("MONGODB_URI must use TLS in production");
      }
    }
  }

  if (authURL) {
    try {
      const url = new URL(authURL);
      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      ) {
        errors.push("BETTER_AUTH_URL must be an HTTP(S) API origin");
      }
    } catch {
      errors.push("BETTER_AUTH_URL must be a valid HTTP(S) API origin");
    }
    if (
      process.env.NODE_ENV === "production" &&
      !isSecureProductionOrigin(authURL)
    ) {
      errors.push("BETTER_AUTH_URL must be a public HTTPS origin in production");
    }
  }

  if (webOrigin) {
    const origins = webOrigin.split(",").map((origin) => origin.trim());
    if (origins.some((origin) => !isHttpOrigin(origin))) {
      errors.push("WEB_ORIGIN must contain comma-separated HTTP(S) origins");
    } else if (process.env.NODE_ENV === "production") {
      const hasPublicOrigin = origins.some((origin) =>
        isSecureProductionOrigin(origin),
      );
      if (!hasPublicOrigin) {
        errors.push(
          "WEB_ORIGIN must contain at least one public HTTPS origin in production",
        );
      }
      const hasInsecureNonLoopbackOrigin = origins.some((origin) => {
        const hostname = new URL(origin).hostname;
        return (
          !isLoopbackHostname(hostname) && !isSecureProductionOrigin(origin)
        );
      });
      if (hasInsecureNonLoopbackOrigin) {
        errors.push(
          "WEB_ORIGIN non-loopback origins must be public HTTPS origins in production",
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid API environment: ${errors.join("; ")}`);
  }

  const hasGoogleClientId = Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
  const hasGoogleClientSecret = Boolean(
    process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
  if (hasGoogleClientId !== hasGoogleClientSecret) {
    console.warn(
      "Google OAuth is disabled; configure both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
    );
  }

  const hasSSLCommerzStoreId = Boolean(
    process.env.SSLCOMMERZ_STORE_ID?.trim(),
  );
  const hasSSLCommerzPassword = Boolean(
    process.env.SSLCOMMERZ_STORE_PASSWORD?.trim(),
  );
  if (hasSSLCommerzStoreId !== hasSSLCommerzPassword) {
    console.warn(
      "SSLCommerz payments are disabled; configure both SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD.",
    );
  } else if (hasSSLCommerzStoreId) {
    const sandboxValue = (
      process.env.SSLCOMMERZ_IS_SANDBOX ?? "true"
    ).trim().toLowerCase();
    if (sandboxValue !== "true" && sandboxValue !== "false") {
      console.warn(
        "SSLCommerz payments are disabled; SSLCOMMERZ_IS_SANDBOX must be true or false.",
      );
    }
  }
}
