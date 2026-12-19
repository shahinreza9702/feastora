import type { ReactNode } from "react";
import { PanelRouteLayout } from "@/components/panel-route-layout";

export default function PanelLayout({ children }: { children: ReactNode }) {
  return <PanelRouteLayout>{children}</PanelRouteLayout>;
}
