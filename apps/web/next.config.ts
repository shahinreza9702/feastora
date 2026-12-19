import type { NextConfig } from "next";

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

if (process.env.NODE_ENV === "production") {
  const invalidVariables: string[] = [];
  const publicAPIURL = process.env.NEXT_PUBLIC_API_URL?.trim();
  const publicAppURL = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (!publicAPIURL) invalidVariables.push("NEXT_PUBLIC_API_URL is required");
  if (!publicAppURL) invalidVariables.push("NEXT_PUBLIC_APP_URL is required");

  if (publicAPIURL) {
    try {
      const url = new URL(publicAPIURL);
      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.username ||
        url.password ||
        !url.pathname.replace(/\/+$/, "").endsWith("/api") ||
        url.search ||
        url.hash
      ) {
        invalidVariables.push(
          "NEXT_PUBLIC_API_URL must be an HTTP(S) API URL ending in /api without credentials",
        );
      }
      if (url.protocol !== "https:" || isLoopbackHostname(url.hostname)) {
        invalidVariables.push(
          "NEXT_PUBLIC_API_URL must use a public HTTPS origin in production",
        );
      }
    } catch {
      invalidVariables.push("NEXT_PUBLIC_API_URL must be a valid HTTP(S) URL");
    }
  }

  if (publicAppURL) {
    try {
      const url = new URL(publicAppURL);
      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      ) {
        invalidVariables.push(
          "NEXT_PUBLIC_APP_URL must be an HTTP(S) web origin without credentials or a path",
        );
      }
      if (url.protocol !== "https:" || isLoopbackHostname(url.hostname)) {
        invalidVariables.push(
          "NEXT_PUBLIC_APP_URL must use a public HTTPS origin in production",
        );
      }
    } catch {
      invalidVariables.push("NEXT_PUBLIC_APP_URL must be a valid HTTP(S) URL");
    }
  }

  if (invalidVariables.length > 0) {
    throw new Error(`Invalid web environment: ${invalidVariables.join("; ")}`);
  }
}

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
