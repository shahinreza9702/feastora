"use client";

import { useEffect, useState } from "react";
import { authClient } from "./auth-client";
import { resolveAuthSessionStatus } from "./auth-session-state";

const SESSION_RESOLUTION_TIMEOUT_MS = 12_000;

export function useAuthSession() {
  const { data: session, isPending, error, refetch } = authClient.useSession();
  const [timedOutAttempt, setTimedOutAttempt] = useState<number | null>(null);
  const [retryError, setRetryError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const hasSession = Boolean(session);

  useEffect(() => {
    if (!isPending || hasSession) return;
    const timeout = window.setTimeout(
      () => setTimedOutAttempt(retryCount),
      SESSION_RESOLUTION_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [hasSession, isPending, retryCount]);

  function retry(): void {
    setTimedOutAttempt(null);
    setRetryError(false);
    setRetryCount((count) => count + 1);
    void refetch().then(
      () => setRetryError(false),
      () => setRetryError(true),
    );
  }

  const status = resolveAuthSessionStatus({
    isPending,
    hasSession,
    hasError: Boolean(error) || retryError,
    timedOut: isPending && timedOutAttempt === retryCount,
  });

  return { session, status, retry };
}
