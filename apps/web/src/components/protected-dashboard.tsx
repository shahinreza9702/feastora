"use client";

import { LoaderCircle, LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  authClient,
  dashboardPathForRole,
  type AppRole,
} from "@/lib/auth-client";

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
  const { data: session, isPending } = authClient.useSession();
  const [errorMessage, setErrorMessage] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    if (isPending) return;
    if (!session) {
      router.replace("/login");
      return;
    }
    if (session.user.role !== role) {
      router.replace(dashboardPathForRole(session.user.role));
    }
  }, [isPending, role, router, session]);

  async function signOut() {
    setErrorMessage("");
    setIsSigningOut(true);
    const { error } = await authClient.signOut();
    if (error) {
      setErrorMessage(error.message ?? "Sign out failed");
      setIsSigningOut(false);
      return;
    }
    router.replace("/");
  }

  if (
    isPending ||
    !session ||
    session.user.role !== role
  ) {
    return (
      <main className="auth-page">
        <div className="auth-loading" role="status">
          <LoaderCircle aria-hidden="true" className="auth-spinner" size={20} />
          Checking your access…
        </div>
      </main>
    );
  }

  return (
    <main className="dashboard-page">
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
    </main>
  );
}
