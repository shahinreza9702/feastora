"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import {
  authRedirectContext,
  authSuccessPath,
  loginPathForReturnTo,
} from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";

export function DashboardRedirect() {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();

  useEffect(() => {
    if (status === "loading" || status === "error") return;
    const redirect = authRedirectContext(window.location.search, {
      configuredAppURL: process.env.NEXT_PUBLIC_APP_URL,
      currentOrigin: window.location.origin,
      isProduction: process.env.NODE_ENV === "production",
    });
    if (status === "authenticated" && session) {
      router.replace(
        authSuccessPath(
          session.user.role,
          redirect.returnTo,
          redirect.appOrigin,
        ),
      );
      return;
    }

    const returnTo =
      redirect.returnTo ??
      `${window.location.pathname}${window.location.search}${window.location.hash}`;
    router.replace(loginPathForReturnTo(returnTo, redirect.appOrigin));
  }, [router, session, status]);

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  return <AuthSessionLoading message="Opening your account…" />;
}
