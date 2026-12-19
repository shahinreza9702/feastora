import type { ReactNode } from "react";
import type { Metadata } from "next";
import { PublicSiteChrome } from "@/components/public-site-chrome";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <PublicSiteChrome>{children}</PublicSiteChrome>;
}
