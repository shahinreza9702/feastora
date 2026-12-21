"use client";

import {
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  Package,
  ReceiptText,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  BookingsPerManagerPanel,
  MonthlyRevenuePanel,
  PopularPackagesPanel,
  StatusDistributionPanel,
  TrendChartPanel,
} from "@/components/overview-charts";
import { formatBookingDate } from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";
import { paymentStatusLabel } from "@/lib/payments";
import {
  dashboardApiJson,
  type DashboardOverviewData,
} from "@/lib/dashboard";
import type { AppRole } from "@/lib/auth-client";

const roleTitle: Record<AppRole, string> = {
  CUSTOMER: "Customer",
  MANAGER: "Manager",
  ADMIN: "Administrator",
};

const roleDescription: Record<AppRole, string> = {
  CUSTOMER: "Track your catering bookings, confirmed events, and verified payments.",
  MANAGER: "Track your packages, booking requests, event progress, and verified revenue.",
  ADMIN: "Track customers, managers, packages, bookings, and verified platform revenue.",
};

const statusNames: Record<string, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
};

interface StatDefinition {
  key: string;
  label: string;
  money?: boolean;
  detail?: string;
}

const headlineStats: Record<AppRole, StatDefinition[]> = {
  CUSTOMER: [
    { key: "totalBookings", label: "Total Bookings" },
    { key: "pendingRequests", label: "Pending Requests" },
    { key: "confirmedBookings", label: "Confirmed Bookings" },
    { key: "completedEvents", label: "Completed Events" },
    {
      key: "totalAmountPaid",
      label: "Total Amount Paid",
      money: true,
      detail: "Verified successful BDT payments",
    },
  ],
  MANAGER: [
    { key: "totalCateringPackages", label: "Total Catering Packages" },
    { key: "totalBookingRequests", label: "Total Booking Requests" },
    { key: "confirmedBookings", label: "Confirmed Bookings" },
    { key: "completedEvents", label: "Completed Events" },
    {
      key: "totalRevenue",
      label: "Total Revenue",
      money: true,
      detail: "Verified successful BDT payments",
    },
    {
      key: "completedAwaitingPayment",
      label: "Completed Events Awaiting Payment",
    },
  ],
  ADMIN: [
    { key: "totalRegisteredCustomers", label: "Total Registered Customers" },
    { key: "totalCateringManagers", label: "Total Catering Managers" },
    { key: "totalCateringPackages", label: "Total Catering Packages" },
    { key: "totalBookings", label: "Total Bookings" },
    { key: "totalCompletedEvents", label: "Total Completed Events" },
    {
      key: "totalRevenueReceived",
      label: "Total Revenue Received",
      money: true,
      detail: "Verified successful BDT payments",
    },
  ],
};

const paymentStats: Partial<Record<AppRole, StatDefinition[]>> = {
  MANAGER: [
    {
      key: "totalRevenueReceived",
      label: "Total Revenue Received",
      money: true,
      detail: "Verified successful BDT payments",
    },
    {
      key: "successfulTransactions",
      label: "Successful Transactions",
      detail: "Provider-verified payment records",
    },
    {
      key: "pendingPaymentAmount",
      label: "Pending Payment Attempts",
      money: true,
      detail: "Started but not yet verified",
    },
  ],
  ADMIN: [
    {
      key: "totalRevenueReceived",
      label: "Total Revenue Received",
      money: true,
      detail: "Verified successful BDT payments",
    },
    {
      key: "successfulTransactions",
      label: "Successful Transactions",
      detail: "Provider-verified payment records",
    },
    {
      key: "pendingPaymentAmount",
      label: "Pending Payment Attempts",
      money: true,
      detail: "Started but not yet verified",
    },
  ],
};

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

function DashboardNavigationLink({
  href,
  current,
  children,
}: {
  href: string;
  current?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      aria-current={current ? "page" : undefined}
      className={`dashboard-nav__link${current ? " dashboard-nav__link--active" : ""}`}
      href={href}
    >
      {children}
    </Link>
  );
}

function formatStat(value: number, definition: StatDefinition): string {
  return definition.money
    ? formatPrice(value)
    : value.toLocaleString("en-US");
}

function formatActivityDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(date);
}

function paymentsBasePath(role: AppRole): string {
  if (role === "ADMIN") return "/dashboard/admin/transactions";
  return `/dashboard/${role.toLowerCase()}/payments`;
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" className="dashboard-skeleton" role="status">
      <span className="sr-only">Loading dashboard data…</span>
      <div aria-hidden="true" className="dashboard-skeleton__cards">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="dashboard-skeleton__card" key={index} />
        ))}
      </div>
      <div aria-hidden="true" className="dashboard-skeleton__panel" />
      <div aria-hidden="true" className="dashboard-skeleton__panel" />
    </div>
  );
}

export function DashboardOverview({
  role,
  userId,
}: {
  role: AppRole;
  userId: string;
}) {
  const [overview, setOverview] = useState<DashboardOverviewData | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [appliedRange, setAppliedRange] = useState("");
  const [filterError, setFilterError] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const query = useMemo(() => {
    const params = new URLSearchParams();
    const [appliedFrom = "", appliedTo = ""] = appliedRange
      ? appliedRange.split("|")
      : [];
    params.set("from", appliedFrom || today);
    params.set("to", appliedTo || today);
    return params.toString();
  }, [appliedRange, today]);
  const loadKey = JSON.stringify({ query, refreshKey, userId, role });
  const isLoading = loadedKey !== loadKey;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let active = true;
    dashboardApiJson<DashboardOverviewData>(
      `/dashboard/overview${query ? `?${query}` : ""}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then((result) => {
        if (active) {
          setOverview(result);
          setErrorMessage("");
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Dashboard analytics could not be loaded.",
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
  }, [loadKey, query, userId]);

  function applyDateRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((fromDate && !toDate) || (!fromDate && toDate)) {
      setFilterError("Select both a start date and an end date.");
      return;
    }
    if (fromDate && toDate && fromDate > toDate) {
      setFilterError("The start date must be on or before the end date.");
      return;
    }
    if (fromDate && toDate) {
      const inclusiveDays =
        Math.round(
          (new Date(`${toDate}T00:00:00.000Z`).getTime() -
            new Date(`${fromDate}T00:00:00.000Z`).getTime()) /
            DAY_MS,
        ) + 1;
      if (inclusiveDays > MAX_RANGE_DAYS) {
        setFilterError(`Choose a date range of ${MAX_RANGE_DAYS} days or fewer.`);
        return;
      }
    }
    setFilterError("");
    setErrorMessage("");
    setAppliedRange(fromDate && toDate ? `${fromDate}|${toDate}` : "");
  }

  function selectToday() {
    setFromDate(today);
    setToDate(today);
    setFilterError("");
    setErrorMessage("");
    setAppliedRange(`${today}|${today}`);
  }

  function resetDateRange() {
    setFromDate("");
    setToDate("");
    setFilterError("");
    setErrorMessage("");
    setAppliedRange("");
  }

  const stats = overview?.stats ?? {};
  const roleLower = role.toLowerCase();
  const awaitingPayments = overview?.awaitingPayments ?? [];
  const recentBookings = overview?.recentBookings ?? [];
  const recentPayments = overview?.recentPayments ?? [];
  const [appliedFrom = "", appliedTo = ""] = appliedRange
    ? appliedRange.split("|")
    : [];
  const selectedRangeLabel =
    appliedFrom && appliedTo
      ? `${appliedFrom} to ${appliedTo} (UTC)`
      : `Today (${today} UTC)`;

  return (
    <section className="dashboard-shell">
      {role === "CUSTOMER" ? (
        <nav className="dashboard-nav" aria-label="Customer account">
          <DashboardNavigationLink current href="/dashboard/customer">
            <CalendarDays aria-hidden="true" size={16} /> Overview
          </DashboardNavigationLink>
          <DashboardNavigationLink href="/dashboard/customer/packages">
            <Package aria-hidden="true" size={16} /> Browse packages
          </DashboardNavigationLink>
          <DashboardNavigationLink href="/dashboard/customer/bookings">
            <CalendarDays aria-hidden="true" size={16} /> My bookings
          </DashboardNavigationLink>
          <DashboardNavigationLink href="/dashboard/customer/payments">
            <ReceiptText aria-hidden="true" size={16} /> Payments
          </DashboardNavigationLink>
          <DashboardNavigationLink href="/dashboard/customer/profile">
            <UserRound aria-hidden="true" size={16} /> Profile
          </DashboardNavigationLink>
        </nav>
      ) : null}

      <div className="dashboard-overview-heading">
        <div>
          <h2>{roleTitle[role]} overview</h2>
          <p>{roleDescription[role]}</p>
        </div>
        {role === "CUSTOMER" ? (
          <Link className="button button--small" href="/dashboard/customer/packages">
            Explore packages <ArrowRight aria-hidden="true" size={15} />
          </Link>
        ) : null}
      </div>

      <form className="dashboard-date-filter" onSubmit={applyDateRange}>
        <label>
          From (UTC)
          <input
            max={toDate || undefined}
            onChange={(event) => setFromDate(event.target.value)}
            type="date"
            value={fromDate}
          />
        </label>
        <label>
          To (UTC)
          <input
            min={fromDate || undefined}
            onChange={(event) => setToDate(event.target.value)}
            type="date"
            value={toDate}
          />
        </label>
        <button
          className="button button--quiet button--small"
          disabled={isLoading}
          onClick={selectToday}
          type="button"
        >
          Today
        </button>
        <button className="button button--small" disabled={isLoading} type="submit">
          <ChartNoAxesCombined aria-hidden="true" size={15} />
          Apply range
        </button>
        <button
          className="button button--quiet button--small"
          disabled={isLoading}
          onClick={resetDateRange}
          type="button"
        >
          Reset
        </button>
        <span className="dashboard-date-filter__range">
          Showing: <strong>{selectedRangeLabel}</strong>
        </span>
      </form>

      {filterError ? (
        <p className="notice notice--error dashboard-notice" role="alert">
          {filterError}
        </p>
      ) : null}

      {errorMessage ? (
        <div className="notice notice--error dashboard-notice" role="alert">
          <span>{errorMessage}</span>
          <button
            className="button button--quiet button--small"
            onClick={() => setRefreshKey((value) => value + 1)}
            type="button"
          >
            Retry
          </button>
        </div>
      ) : null}

      <section
        aria-busy={isLoading}
        aria-label={`${roleTitle[role]} summary statistics`}
        className="dashboard-stat-grid"
      >
        {headlineStats[role].map((definition) => (
          <article className="dashboard-stat-card" key={definition.key}>
            <span>{definition.label}</span>
            <strong>
              {isLoading
                ? "—"
                : formatStat(stats[definition.key] ?? 0, definition)}
            </strong>
            {definition.detail ? <small>{definition.detail}</small> : null}
          </article>
        ))}
      </section>

      {paymentStats[role] ? (
        <section
          aria-labelledby="dashboard-payment-overview-title"
          className="dashboard-panel dashboard-payment-overview"
        >
          <div className="dashboard-panel__heading">
            <h2 id="dashboard-payment-overview-title">Payment and revenue overview</h2>
            <Link href={paymentsBasePath(role)}>
              View payment records <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
          <div className="dashboard-stat-grid dashboard-stat-grid--compact">
            {paymentStats[role]?.map((definition) => (
              <article className="dashboard-stat-card" key={definition.key}>
                <span>{definition.label}</span>
                <strong>
                  {isLoading
                    ? "—"
                    : formatStat(stats[definition.key] ?? 0, definition)}
                </strong>
                {definition.detail ? <small>{definition.detail}</small> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {isLoading ? (
        <DashboardSkeleton />
      ) : overview ? (
        <>
          <div className="dashboard-chart-grid">
            <StatusDistributionPanel entries={overview.charts.bookingStatuses} />
            <TrendChartPanel
              description="Booking requests created per day in the selected range."
              points={overview.charts.bookingTrends}
              title="Bookings over time"
            />
            {overview.charts.revenueTrends ? (
              <TrendChartPanel
                description={
                  role === "CUSTOMER"
                    ? "Verified payments per day in the selected range."
                    : "Verified revenue received per day in the selected range."
                }
                money
                points={overview.charts.revenueTrends}
                title={
                  role === "CUSTOMER"
                    ? "Verified payments over time"
                    : "Verified revenue over time"
                }
              />
            ) : null}
            {overview.charts.monthlyRevenue ? (
              <MonthlyRevenuePanel points={overview.charts.monthlyRevenue} />
            ) : null}
            {overview.charts.popularPackages ? (
              <PopularPackagesPanel items={overview.charts.popularPackages} />
            ) : null}
            {overview.charts.bookingsByManager ? (
              <BookingsPerManagerPanel items={overview.charts.bookingsByManager} />
            ) : null}
          </div>

          {role === "MANAGER" || awaitingPayments.length > 0 ? (
            <section
              aria-labelledby="dashboard-awaiting-payment-title"
              className="dashboard-panel dashboard-upcoming"
            >
              <div className="dashboard-panel__heading">
                <h2 id="dashboard-awaiting-payment-title">
                  Completed events awaiting payment
                </h2>
                <Link href={`/dashboard/${roleLower}/bookings`}>
                  View bookings <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              {awaitingPayments.length > 0 ? (
                awaitingPayments.map((booking) => (
                  <Link
                    href={`/dashboard/${roleLower}/bookings/${encodeURIComponent(booking._id)}`}
                    key={booking._id}
                  >
                    <span>
                      <strong>
                        {booking.event.title} · {booking.packageSnapshot.name}
                      </strong>
                      <small>
                        {booking.bookingReference}
                        {booking.customerContact?.name
                          ? ` · ${booking.customerContact.name}`
                          : ""}
                        {" · "}
                        {formatBookingDate(booking.event.startsAt)}
                      </small>
                    </span>
                    <span className="dashboard-upcoming__meta">
                      <strong>{formatPrice(booking.totalAmount)}</strong>
                      <small>
                        {role === "CUSTOMER"
                          ? "Open booking to pay"
                          : "Awaiting customer payment"}
                      </small>
                    </span>
                  </Link>
                ))
              ) : (
                <p className="dashboard-empty">
                  No completed events are awaiting payment.
                </p>
              )}
            </section>
          ) : null}

          {overview.upcomingBookings?.length ? (
            <section className="dashboard-panel dashboard-upcoming">
              <h2>Upcoming confirmed events</h2>
              {overview.upcomingBookings.map((booking) => (
                <Link
                  href={`/dashboard/customer/bookings/${encodeURIComponent(booking._id)}`}
                  key={booking._id}
                >
                  <span>
                    <strong>{booking.event.title}</strong>
                    <small>{booking.packageSnapshot.name}</small>
                  </span>
                  <span>{formatBookingDate(booking.event.startsAt)}</span>
                </Link>
              ))}
            </section>
          ) : null}

          {recentPayments.length > 0 ? (
            <section className="dashboard-panel dashboard-activity">
              <div className="dashboard-panel__heading">
                <h2>Recent transactions</h2>
                <Link href={paymentsBasePath(role)}>
                  View payments <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              <ul className="dashboard-activity-list">
                {recentPayments.map((payment) => (
                  <li key={payment._id}>
                    <Link
                      href={`${paymentsBasePath(role)}/${encodeURIComponent(payment._id)}`}
                    >
                      <span>
                        <strong>{payment.transactionId}</strong>
                        <small>{formatActivityDate(payment.createdAt)}</small>
                      </span>
                      <span className="dashboard-activity-list__value">
                        <strong>{formatPrice(payment.amount)}</strong>
                        <small>{paymentStatusLabel(payment.paymentStatus)}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="dashboard-panel dashboard-recent">
            <div className="dashboard-panel__heading">
              <h2>Recent bookings</h2>
              <Link href={`/dashboard/${roleLower}/bookings`}>
                View all <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
            {recentBookings.length > 0 ? (
              <div className="dashboard-table-wrap">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th scope="col">Reference</th>
                      <th scope="col">Event</th>
                      {role !== "CUSTOMER" ? (
                        <th scope="col">Customer</th>
                      ) : null}
                      <th scope="col">Package</th>
                      <th scope="col">Event date</th>
                      <th scope="col">Status</th>
                      <th scope="col">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentBookings.map((booking) => (
                      <tr key={booking._id}>
                        <td>
                          <Link
                            href={`/dashboard/${roleLower}/bookings/${encodeURIComponent(booking._id)}`}
                          >
                            {booking.bookingReference}
                          </Link>
                        </td>
                        <td>{booking.event.title}</td>
                        {role !== "CUSTOMER" ? (
                          <td>
                            {booking.customerContact?.name || "Customer"}
                          </td>
                        ) : null}
                        <td>{booking.packageSnapshot.name}</td>
                        <td>{formatBookingDate(booking.event.startsAt)}</td>
                        <td>{statusNames[booking.status] ?? booking.status}</td>
                        <td>{formatPrice(booking.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="dashboard-empty">No bookings have been recorded yet.</p>
            )}
          </section>

          {role === "ADMIN" && overview.recentUsers?.length ? (
            <section className="dashboard-panel dashboard-activity">
              <div className="dashboard-panel__heading">
                <h2>Recent account activity</h2>
                <Link href="/dashboard/admin/users">
                  Manage users <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              <ul className="dashboard-activity-list">
                {overview.recentUsers.map((user) => (
                  <li key={user._id}>
                    <span>
                      <strong>{user.name || user.email}</strong>
                      <small>{user.email}</small>
                    </span>
                    <span className="dashboard-activity-list__value">
                      <strong>{user.role}</strong>
                      <small>{formatActivityDate(user.createdAt)}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <p className="notice dashboard-notice">
          Dashboard data is not available. Try refreshing the page.
        </p>
      )}
    </section>
  );
}
