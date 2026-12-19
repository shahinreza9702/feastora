import type { ReactNode } from "react";
import type { Metadata } from "next";
import { PanelRouteLayout } from "@/components/panel-route-layout";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function PanelLayout({ children }: { children: ReactNode }) {
  return <PanelRouteLayout>{children}</PanelRouteLayout>;
}
