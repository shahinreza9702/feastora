import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import { ToastProvider } from "@/components/toast-provider";
import "./globals.css";

const serif = Fraunces({
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
});

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
    title: "Feastora | Gather around something delicious",
  description: "Thoughtful catering for the moments that bring people together.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "Feastora",
  title: "Feastora | Gather around something delicious",
    description: "Thoughtful catering for the moments that bring people together.",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html className={`${serif.variable} ${sans.variable}`} lang="en" data-scroll-behavior="smooth">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
