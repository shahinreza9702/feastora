"use client";

import { z } from "zod";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { useToast } from "@/components/toast-provider";
import { GoogleSignIn } from "@/components/google-sign-in";
import {
  AuthSessionLoading,
} from "@/components/auth-session-status";
import {
  authRedirectContext,
  authSuccessPath,
} from "@/lib/auth-redirect";
import { resolveLoginPageDecision } from "@/lib/auth-navigation";
import { useAuthSession } from "@/lib/use-auth-session";
const emailSchema = z.string().trim().email("Enter a valid email address");
const registrationSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
    email: emailSchema,
    password: z
      .string()
      .min(12, "Password must be at least 12 characters")
      .max(128, "Password must be at most 128 characters")
      .regex(/[a-z]/, "Password needs a lowercase letter")
      .regex(/[A-Z]/, "Password needs an uppercase letter")
      .regex(/[0-9]/, "Password needs a number")
      .regex(/[^A-Za-z0-9]/, "Password needs a symbol"),
    confirmPassword: z.string(),
    phone: z
      .string()
      .trim()
      .min(7, "Enter a valid contact phone number")
      .max(25, "Contact phone must be at most 25 characters")
      .regex(/^[+0-9().\-\s]+$/, "Enter a valid contact phone number"),
    address: z
      .string()
      .trim()
      .min(5, "Enter your contact address")
      .max(250, "Address must be at most 250 characters"),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

interface AuthFormProps {
  mode: "login" | "register";
}

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const toast = useToast();
  const { session, status: sessionStatus, retry: retrySession } =
    useAuthSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (sessionStatus !== "authenticated" || !session) return;
    const decision = resolveLoginPageDecision({
      status: sessionStatus,
      role: session.user.role,
      search: window.location.search,
      configuredAppURL: process.env.NEXT_PUBLIC_APP_URL,
      currentOrigin: window.location.origin,
      isProduction: process.env.NODE_ENV === "production",
    });
    if (decision.action === "redirect") {
      router.replace(decision.href);
    }
  }, [router, session, sessionStatus]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");

    const diag = (message: string) => {
      if (process.env.NODE_ENV !== "production") {
        console.log(`[auth-form] ${message}`);
      }
    };

    diag("Submit handler entered");

    if (mode === "register") {
      const parsed = registrationSchema.safeParse({
        name,
        email,
        password,
        confirmPassword,
        phone,
        address,
      });
      if (!parsed.success) {
        const message = parsed.error.issues[0]?.message ?? "Check your details";
        diag("Register validation failed");
        setErrorMessage(message);
        toast.error(message);
        return;
      }
    } else {
      const parsed = z
        .object({ email: emailSchema, password: z.string().min(1) })
        .safeParse({ email, password });
      if (!parsed.success) {
        const message = parsed.error.issues[0]?.message ?? "Check your details";
        diag("Login validation failed");
        setErrorMessage(message);
        toast.error(message);
        return;
      }
      diag("Login validation passed");
    }

    setIsSubmitting(true);
    try {
      const redirect = authRedirectContext(window.location.search, {
        configuredAppURL: process.env.NEXT_PUBLIC_APP_URL,
        currentOrigin: window.location.origin,
        isProduction: process.env.NODE_ENV === "production",
      });
      diag("Redirect context computed");
      const signUpPayload = {
        name: name.trim(),
        email: email.trim(),
        password,
        phone: phone.trim(),
        address: address.trim(),
        callbackURL: redirect.callbackURL,
      };
      diag("Invoking sign-in method");
      const result =
        mode === "register"
          ? await authClient.signUp.email(signUpPayload)
          : await authClient.signIn.email({
              email: email.trim(),
              password,
              callbackURL: redirect.callbackURL,
            });
      diag(`API response status: ${result.error ? "error" : "success"}`);

      if (result.error) {
        const message = result.error.message ?? "Authentication failed";
        setErrorMessage(message);
        toast.error(message);
        return;
      }
      if (result.data?.user) {
        toast.success(
          mode === "register"
            ? "Account created. Welcome to Feastora."
            : "Signed in successfully.",
        );
        router.replace(
          authSuccessPath(
            result.data.user.role,
            redirect.returnTo,
            redirect.appOrigin,
          ),
        );
      } else {
        const message = "Authentication did not return a user session";
        setErrorMessage(message);
        toast.error(message);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to complete sign-in";
      diag(`API error: ${message}`);
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (sessionStatus === "loading") {
    return <AuthSessionLoading message="Checking your session…" />;
  }
  if (sessionStatus === "authenticated") {
    return <AuthSessionLoading message="Opening your account…" />;
  }

  const passwordInput = (
    <>
      <label className="auth-field" htmlFor="password">
        <span>Password</span>
        <span className="auth-password">
          <input
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            id="password"
            maxLength={128}
            onChange={(event) => setPassword(event.target.value)}
            required
            type={showPassword ? "text" : "password"}
            value={password}
          />
          <button
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="auth-password__toggle"
            onClick={() => setShowPassword((visible) => !visible)}
            type="button"
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </label>
      {mode === "register" ? (
        <label className="auth-field" htmlFor="confirmPassword">
          <span>Confirm password</span>
          <input
            autoComplete="new-password"
            id="confirmPassword"
            maxLength={128}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
            type={showPassword ? "text" : "password"}
            value={confirmPassword}
          />
        </label>
      ) : null}
    </>
  );

  return (
    <main className="auth-page">
      <section aria-labelledby="auth-title" className="auth-card">
        <span className="eyebrow">
          {mode === "register" ? "Join Feastora" : "Welcome back"}
        </span>
        <h1 id="auth-title">
          {mode === "register" ? "Create your account" : "Sign in to Feastora"}
        </h1>
        <p className="auth-card__intro">
          {mode === "register"
            ? "Save your place at the table and keep your plans close."
            : "Sign in to continue to your Feastora account."}
        </p>

        <GoogleSignIn
          disabled={isSubmitting}
          onBusyChange={setIsSubmitting}
          onError={setErrorMessage}
        />

        <div className="auth-divider"><span>or continue with email</span></div>

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {sessionStatus === "error" ? (
            <div className="auth-error" role="alert">
              Session verification failed. You can still try to sign in, or{" "}
              <button onClick={retrySession} type="button">
                retry the session check
              </button>.
            </div>
          ) : null}
          {mode === "register" ? (
            <>
              <label className="auth-field" htmlFor="name">
                <span>Full name</span>
                <input
                  autoComplete="name"
                  id="name"
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                  required
                  value={name}
                />
              </label>
              <label className="auth-field" htmlFor="phone">
                <span>Phone number</span>
                <input
                  autoComplete="tel"
                  id="phone"
                  maxLength={25}
                  minLength={7}
                  onChange={(event) => setPhone(event.target.value)}
                  required
                  type="tel"
                  value={phone}
                />
              </label>
              <label className="auth-field" htmlFor="address">
                <span>Contact address</span>
                <input
                  autoComplete="street-address"
                  id="address"
                  maxLength={250}
                  minLength={5}
                  onChange={(event) => setAddress(event.target.value)}
                  required
                  value={address}
                />
              </label>
            </>
          ) : null}
          <label className="auth-field" htmlFor="email">
            <span>Email address</span>
            <input
              autoComplete="email"
              id="email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          {passwordInput}

          {mode === "register" ? (
            <p className="auth-password-hint">
              Use 12 or more characters with uppercase and lowercase letters, a
              number, and a symbol.
            </p>
          ) : null}

          {errorMessage ? (
            <p className="auth-error" role="alert">{errorMessage}</p>
          ) : null}

          <button className="button auth-submit" disabled={isSubmitting} type="submit">
            {isSubmitting ? (
              <>
                <LoaderCircle aria-hidden="true" className="auth-spinner" size={17} />
                Please wait…
              </>
            ) : mode === "register" ? (
              "Create account"
            ) : (
              "Sign in"
            )}
          </button>
        </form>

        <p className="auth-switch">
          {mode === "register" ? "Already have an account?" : "New to Feastora?"}{" "}
          <Link href={mode === "register" ? "/login" : "/register"}>
            {mode === "register" ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </section>
    </main>
  );
}
