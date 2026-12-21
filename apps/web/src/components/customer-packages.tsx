"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { PackageBrowser } from "@/components/package-browser";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";

export function CustomerPackages() {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();

  useEffect(() => {
    if (status === "loading" || status === "error") return;
    if (status === "unauthenticated") {
      router.replace(
        loginPathForReturnTo(
          window.location.pathname + window.location.search,
          window.location.origin,
        ),
      );
      return;
    }
    if (session && session.user.role !== "CUSTOMER") {
      router.replace("/unauthorized");
    }
  }, [router, session, status]);

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session || session.user.role !== "CUSTOMER") {
    return <AuthSessionLoading message="Checking your customer account..." />;
  }

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <div className="booking-center__heading">
          <div>
            <span className="eyebrow">Customer workspace</span>
            <h1>Explore catering packages</h1>
            <p>
              Compare fixed per-person prices, menus, and minimum guest counts.
              Submit a booking request with your event details to get started.
            </p>
          </div>
          <Link className="button" href="/dashboard/customer/bookings">
            My bookings <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </div>
        <PackageBrowser />
      </div>
    </main>
  );
}
