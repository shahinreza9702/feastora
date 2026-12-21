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
          background: "#f7f5ef",
          color: "#1d2822",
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
              color: "#7a5a26",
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
              color: "#183f32",
            }}
          >
            That didn’t go as planned.
          </h1>
          <p style={{ margin: "0 0 24px", fontSize: 15, lineHeight: 1.7, color: "#57635b" }}>
            An unexpected error interrupted this page. Try again, or return to
            the CaterPro homepage.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
            <button
              onClick={reset}
              style={{
                minHeight: 46,
                padding: "0 22px",
                border: "1px solid #183f32",
                borderRadius: 999,
                background: "#183f32",
                color: "white",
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
                border: "1px solid #183f32",
                borderRadius: 999,
                color: "#183f32",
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
