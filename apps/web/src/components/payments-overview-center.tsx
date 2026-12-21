"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { PaymentCenter } from "@/components/payment-center";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { formatBookingDate } from "@/lib/bookings";
import {
  dashboardApiJson,
  type DashboardOverviewData,
} from "@/lib/dashboard";
import { formatPrice } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

type PaymentWorkspaceRole = "ADMIN" | "MANAGER";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

const roleCopy: Record<
  PaymentWorkspaceRole,
  {
    eyebrow: string;
    heading: string;
    description: string;
    bookingsPath: string;
    bookingDetailBase: string;
    error: string;
  }
> = {
  ADMIN: {
    eyebrow: "Administrator workspace",
    heading: "Platform revenue and transactions",
    description:
      "Review all customer payments, verify platform revenue, and identify completed events still awaiting payment. Summary metrics cover the last 30 UTC days; filter the transaction list below by status or date.",
    bookingsPath: "/dashboard/admin/bookings",
    bookingDetailBase: "/dashboard/admin/bookings",
    error: "Platform revenue could not be loaded.",
  },
  MANAGER: {
    eyebrow: "Manager workspace",
    heading: "Payments and revenue",
    description:
      "Review customer payments for your assigned bookings, pending payment attempts, and completed events awaiting payment. Summary metrics cover the last 30 UTC days; filter the payment list below by status or date.",
    bookingsPath: "/dashboard/manager/bookings",
    bookingDetailBase: "/dashboard/manager/bookings",
    error: "Payment summary could not be loaded.",
  },
};

export function PaymentsOverviewCenter({
  role,
}: {
  role: PaymentWorkspaceRole;
}) {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [overview, setOverview] = useState<DashboardOverviewData | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const copy = roleCopy[role];
  const loadKey = JSON.stringify({ refreshKey, role, userId: session?.user.id });
  const isLoading =
    status === "authenticated" &&
    session?.user.role === role &&
    loadedKey !== loadKey;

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
    if (session && session.user.role !== role) {
      router.replace("/unauthorized");
    }
  }, [role, router, session, status]);

  useEffect(() => {
    if (status !== "authenticated" || session?.user.role !== role) return;
    const controller = new AbortController();
    let active = true;
    dashboardApiJson<DashboardOverviewData>("/dashboard/overview", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((result) => {
        if (!active) return;
        setOverview(result);
        setErrorMessage("");
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error ? error.message : copy.error,
          );
        }
      })
      .finally(() => {
        if (active) setLoadedKey(loadKey);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [copy.error, loadKey, role, session, status]);

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || session?.user.role !== role) {
    return <AuthSessionLoading message="Checking your access..." />;
  }

  const stats = overview?.stats ?? {};
  const awaitingPayments = overview?.awaitingPayments ?? [];

  return (
    <>
      <section
        aria-labelledby="payments-overview-summary-title"
        className="booking-page payments-overview-summary"
      >
        <div className="booking-page__inner">
          <div className="booking-center__heading">
            <div>
              <span className="eyebrow">{copy.eyebrow}</span>
              <h1 id="payments-overview-summary-title">{copy.heading}</h1>
              <p>{copy.description}</p>
            </div>
            <button
              className="button button--quiet button--small"
              disabled={isLoading}
              onClick={() => setRefreshKey((key) => key + 1)}
              type="button"
            >
              Refresh summary
            </button>
          </div>

          {errorMessage ? (
            <div className="notice notice--error" role="alert">
              <span>{errorMessage}</span>
              <button
                className="text-button"
                onClick={() => setRefreshKey((key) => key + 1)}
                type="button"
              >
                Retry
              </button>
            </div>
          ) : null}

          <div className="dashboard-stat-grid">
            <article className="dashboard-stat-card">
              <span>Total Revenue Received</span>
              <strong>
                {isLoading ? "—" : formatPrice(stats.totalRevenueReceived ?? 0)}
              </strong>
              <small>Verified successful BDT payments</small>
            </article>
            <article className="dashboard-stat-card">
              <span>Successful Transactions</span>
              <strong>
                {isLoading ? "—" : formatNumber(stats.successfulTransactions ?? 0)}
              </strong>
              <small>Provider-validated payment records</small>
            </article>
            <article className="dashboard-stat-card">
              <span>Pending Payment Attempts</span>
              <strong>
                {isLoading ? "—" : formatPrice(stats.pendingPaymentAmount ?? 0)}
              </strong>
              <small>Started but not yet verified</small>
            </article>
            <article className="dashboard-stat-card">
              <span>Completed Events Awaiting Payment</span>
              <strong>
                {isLoading
                  ? "—"
                  : formatNumber(
                      stats.completedEventsAwaitingPayment ??
                        stats.awaitingPaymentBookings ??
                        0,
                    )}
              </strong>
              <small>Completed bookings without verified payment</small>
            </article>
          </div>

          <section
            aria-labelledby="payments-awaiting-title"
            className="admin-overview-section payments-overview-awaiting"
          >
            <div className="admin-overview-section__heading">
              <div>
                <span>Needs follow-up</span>
                <h2 id="payments-awaiting-title">
                  Completed events awaiting payment
                </h2>
              </div>
              <Link className="button button--quiet button--small" href={copy.bookingsPath}>
                Open bookings <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
            {isLoading ? (
              <p className="notice" role="status">
                Loading awaiting-payment bookings...
              </p>
            ) : awaitingPayments.length === 0 ? (
              <p className="notice">No completed events are awaiting payment.</p>
            ) : (
              <div className="dashboard-table-wrap">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th scope="col">Reference</th>
                      <th scope="col">Customer</th>
                      <th scope="col">Event</th>
                      <th scope="col">Event date</th>
                      <th scope="col">Package</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {awaitingPayments.map((booking) => (
                      <tr key={booking._id}>
                        <td>
                          <Link
                            href={`${copy.bookingDetailBase}/${encodeURIComponent(booking._id)}`}
                          >
                            {booking.bookingReference}
                          </Link>
                        </td>
                        <td>
                          {booking.customerContact?.name || "Customer"}
                          <small>{booking.customerContact?.email ?? ""}</small>
                        </td>
                        <td>{booking.event.title}</td>
                        <td>{formatBookingDate(booking.event.startsAt)}</td>
                        <td>{booking.packageSnapshot.name}</td>
                        <td>{formatPrice(booking.totalAmount)}</td>
                        <td>
                          <span className="booking-status booking-status--pending">
                            Awaiting payment
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </section>
      <PaymentCenter role={role} />
    </>
  );
}
