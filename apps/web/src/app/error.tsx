"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Page rendering failed", { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <div className="public-site public-site--standalone">
      <main className="not-found">
        <span className="eyebrow">A small pause</span>
        <h1>That didn’t go as planned.</h1>
        <p>Please try again. If the problem continues, come back to the home page.</p>
        <div className="error-actions">
          <button className="button" onClick={reset}>Try again</button>
          <Link className="button button--quiet" href="/">Return to Homepage</Link>
        </div>
      </main>
    </div>
  );
}
