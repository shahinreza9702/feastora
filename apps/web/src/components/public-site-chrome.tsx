"use client";

import type { ReactNode } from "react";
import { AssistantWidget } from "@/components/assistant-widget";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export function PublicSiteChrome({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="public-site">
        <SiteHeader />
        {children}
        <SiteFooter />
      </div>
      <AssistantWidget className="public-assistant" />
    </>
  );
}
