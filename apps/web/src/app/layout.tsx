import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CaterPro | Gather around something delicious",
  description: "Thoughtful catering for the moments that bring people together.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
