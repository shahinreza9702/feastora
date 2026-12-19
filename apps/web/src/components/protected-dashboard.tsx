"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import {
  authClient,
  dashboardPathForRole,
  type AppRole,
} from "@/lib/auth-client";
import { DashboardOverview } from "@/components/dashboard-overview";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";

const roleLabels: Record<AppRole, string> = {
  CUSTOMER: "Customer",
  MANAGER: "Manager",
  ADMIN: "Administrator",
};

interface ProtectedDashboardProps {
  role: AppRole;
}

export function ProtectedDashboard({ role }: ProtectedDashboardProps) {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [errorMessage, setErrorMessage] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    if (status === "loading" || status === "error") return;
    if (status === "unauthenticated") {
      const currentOrigin = window.location.origin;
      router.replace(
        loginPathForReturnTo(
          `${window.location.pathname}${window.location.search}`,
          currentOrigin,
        ),
      );
      return;
    }
    if (session && session.user.role !== role) {
      router.replace(dashboardPathForRole(session.user.role));
    }
  }, [role, router, session, status]);

  async function signOut() {
    setErrorMessage("");
    setIsSigningOut(true);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setErrorMessage(error.message ?? "Sign out failed");
        return;
      }
      router.replace("/");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Sign out failed",
      );
    } finally {
      setIsSigningOut(false);
    }
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session) {
    return <AuthSessionLoading message="Checking your access…" />;
  }
  if (session.user.role !== role) {
    return <AuthSessionLoading message="Opening your account…" />;
  }

  return (
    <main className="dashboard-page dashboard-page--overview">
      <section aria-labelledby="dashboard-title" className="dashboard-card">
        <span className="eyebrow">{roleLabels[role]} account</span>
        <h1 id="dashboard-title">Welcome, {session.user.name}</h1>
        <p className="dashboard-card__email">{session.user.email}</p>
        <div className="dashboard-role">
          <span>Account role</span>
          <strong>{roleLabels[role]}</strong>
        </div>
        <p className="dashboard-card__note">
          Review the bookings available to your account, and track updates to
          your catering events.
        </p>
        <div className="dashboard-actions">
          <Link
            className="button"
            href={`/dashboard/${role.toLowerCase()}/bookings`}
          >
            View bookings
          </Link>
          {role === "CUSTOMER" ? (
            <Link
              className="button button--quiet"
              href="/dashboard/customer/payments"
            >
              Payment history
            </Link>
          ) : null}
          {role === "ADMIN" ? (
            <Link
              className="button button--quiet"
              href="/dashboard/admin/payments"
            >
              Manage transactions
            </Link>
          ) : null}
          {role === "MANAGER" ? (
            <>
              <Link
                className="button button--quiet"
                href="/dashboard/manager/payments"
              >
                Payment records
              </Link>
              <Link
                className="button button--quiet"
                href="/dashboard/manager/packages"
              >
                Manage packages
              </Link>
            </>
          ) : null}
          {role === "ADMIN" ? (
            <>
              <Link
                className="button button--quiet"
                href="/dashboard/admin/users"
              >
                Manage users
              </Link>
              <Link
                className="button button--quiet"
                href="/dashboard/admin/categories"
              >
                Manage categories
              </Link>
              <Link
                className="button button--quiet"
                href="/dashboard/admin/packages"
              >
                Manage packages
              </Link>
            </>
          ) : null}
          {role === "CUSTOMER" ? (
            <Link className="button button--quiet" href="/packages">
              Browse packages
            </Link>
          ) : null}
        </div>
        {errorMessage ? (
          <p className="auth-error" role="alert">{errorMessage}</p>
        ) : null}
        <button
          className="button button--quiet dashboard-signout"
          disabled={isSigningOut}
          onClick={() => void signOut()}
          type="button"
        >
          <LogOut aria-hidden="true" size={16} />
          {isSigningOut ? "Signing out…" : "Sign out"}
        </button>
      </section>
      <DashboardOverview
        role={role}
        userId={session.user.id}
      />
    </main>
  );
}
