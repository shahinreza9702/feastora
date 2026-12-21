import type { Metadata } from "next";
import { ToastProvider } from "@/components/toast-provider";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: "CaterPro | Gather around something delicious",
  description: "Thoughtful catering for the moments that bring people together.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "CaterPro",
    title: "CaterPro | Gather around something delicious",
    description: "Thoughtful catering for the moments that bring people together.",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
