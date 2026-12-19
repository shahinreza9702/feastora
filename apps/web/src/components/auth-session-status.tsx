"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";

export function AuthSessionLoading({
  message = "Checking your session…",
}: {
  message?: string;
}) {
  return (
    <main className="auth-page">
      <div className="auth-loading" role="status">
        <LoaderCircle aria-hidden="true" className="auth-spinner" size={20} />
        {message}
      </div>
    </main>
  );
}

export function AuthSessionRecovery({
  onRetry,
  loginHref = "/login",
}: {
  onRetry: () => void;
  loginHref?: string;
}) {
  return (
    <main className="auth-page">
      <section aria-labelledby="session-recovery-title" className="auth-card">
        <span className="eyebrow">Account check</span>
        <h1 id="session-recovery-title">We couldn’t verify your session.</h1>
        <p className="auth-card__intro">
          Check your connection and try again, or sign in to refresh your
          session.
        </p>
        <div className="dashboard-actions">
          <button className="button" onClick={onRetry} type="button">
            Try again
          </button>
          <Link className="button button--quiet" href={loginHref}>
            Sign in
          </Link>
        </div>
      </section>
    </main>
  );
}
