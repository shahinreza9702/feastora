"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unexpected application error", {
      message: error.message,
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "32px",
          background: "#faf5ef",
          color: "#352b2f",
          fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          textAlign: "center",
        }}
      >
        <main style={{ maxWidth: 520 }}>
          <p
            style={{
              margin: 0,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "1.5px",
              textTransform: "uppercase",
              color: "#75531f",
            }}
          >
            A small pause
          </p>
          <h1
            style={{
              margin: "12px 0",
              fontFamily: "Fraunces, Georgia, serif",
              fontWeight: 400,
              fontSize: "clamp(34px, 6vw, 48px)",
              lineHeight: 1.05,
              color: "#59283d",
            }}
          >
            That didn’t go as planned.
          </h1>
          <p style={{ margin: "0 0 24px", fontSize: 15, lineHeight: 1.7, color: "#5e5155" }}>
            An unexpected error interrupted this page. Try again, or return to
            the Feastora homepage.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
            <button
              onClick={reset}
              style={{
                minHeight: 46,
                padding: "0 22px",
                border: "1px solid #59283d",
                borderRadius: 999,
                background: "#59283d",
                color: "#fffefa",
                fontSize: 14,
                fontWeight: 600,
                cursor: "pointer",
              }}
              type="button"
            >
              Try again
            </button>
            <Link
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                minHeight: 46,
                padding: "0 22px",
                border: "1px solid #59283d",
                borderRadius: 999,
                color: "#59283d",
                fontSize: 14,
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Return to Homepage
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
