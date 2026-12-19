import type { Metadata } from "next";
import { AssistantWidget } from "@/components/assistant-widget";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "CaterPro | Gather around something delicious",
  description: "Thoughtful catering for the moments that bring people together.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
        <AssistantWidget />
      </body>
    </html>
  );
}
