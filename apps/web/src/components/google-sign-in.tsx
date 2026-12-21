"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/toast-provider";
import { authClient } from "@/lib/auth-client";
import { authRedirectContext } from "@/lib/auth-redirect";

const apiBaseURL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";

interface GoogleConfig {
  googleEnabled: boolean;
}

interface GoogleSignInProps {
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string) => void;
}

export function GoogleSignIn({
  disabled,
  onBusyChange,
  onError,
}: GoogleSignInProps) {
  const toast = useToast();
  const [config, setConfig] = useState<GoogleConfig | null>(null);
  const [configError, setConfigError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadConfig() {
      try {
        const response = await fetch(
          `${apiBaseURL.replace(/\/$/, "")}/auth/config`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("Unable to load auth configuration");

        const result: unknown = await response.json();
        if (
          typeof result !== "object" ||
          result === null ||
          !("data" in result) ||
          typeof result.data !== "object" ||
          result.data === null ||
          !("googleEnabled" in result.data) ||
          typeof result.data.googleEnabled !== "boolean"
        ) {
          throw new Error("Invalid auth configuration response");
        }

        setConfig({ googleEnabled: result.data.googleEnabled });
      } catch {
        if (!controller.signal.aborted) setConfigError(true);
      }
    }

    void loadConfig();
    return () => controller.abort();
  }, []);

  async function signInWithGoogle() {
    onError("");
    onBusyChange(true);
    try {
      const redirect = authRedirectContext(window.location.search, {
        configuredAppURL: process.env.NEXT_PUBLIC_APP_URL,
        currentOrigin: window.location.origin,
        isProduction: process.env.NODE_ENV === "production",
      });
      const { error } = await authClient.signIn.social({
        provider: "google",
        callbackURL: redirect.callbackURL,
      });
      if (error) {
        const message = error.message ?? "Google sign-in failed";
        onError(message);
        toast.error(message);
        onBusyChange(false);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Google sign-in failed";
      onError(message);
      toast.error(message);
      onBusyChange(false);
    }
  }

  if (config?.googleEnabled) {
    return (
      <button
        className="auth-google"
        disabled={disabled}
        onClick={() => void signInWithGoogle()}
        type="button"
      >
        <span aria-hidden="true" className="auth-google__mark">G</span>
        Continue with Google
      </button>
    );
  }

  return (
    <p className="auth-provider-note" role={configError ? "status" : undefined}>
      {configError
        ? "Google sign-in availability could not be checked."
        : config
          ? "Google sign-in is unavailable until OAuth is configured."
          : "Checking Google sign-in availability…"}
    </p>
  );
}
