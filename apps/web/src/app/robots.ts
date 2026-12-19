import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/bookings", "/login", "/register", "/unauthorized"],
    },
    sitemap: new URL("/sitemap.xml", appUrl).toString(),
  };
}
