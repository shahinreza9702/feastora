import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const paths = ["/", "/about", "/contact", "/packages"];

  return paths.map((path) => ({
    url: new URL(path, appUrl).toString(),
  }));
}
