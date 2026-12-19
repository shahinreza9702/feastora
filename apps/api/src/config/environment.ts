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
  }

  if (authURL) {
    try {
      const url = new URL(authURL);
      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      ) {
        errors.push("BETTER_AUTH_URL must be an HTTP(S) API origin");
      }
    } catch {
      errors.push("BETTER_AUTH_URL must be a valid HTTP(S) API origin");
    }
  }

  if (webOrigin) {
    const origins = webOrigin.split(",").map((origin) => origin.trim());
    if (origins.some((origin) => !isHttpOrigin(origin))) {
      errors.push("WEB_ORIGIN must contain comma-separated HTTP(S) origins");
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
