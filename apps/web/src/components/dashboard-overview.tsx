"use client";

import {
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  ReceiptText,
  Users,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { formatBookingDate } from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";
import {
  dashboardApiJson,
  type DashboardOverviewData,
  type DashboardTrendPoint,
} from "@/lib/dashboard";
import type { AppRole } from "@/lib/auth-client";

const roleTitle: Record<AppRole, string> = {
  CUSTOMER: "Customer",
  MANAGER: "Manager",
  ADMIN: "Administrator",
};

const statusNames: Record<string, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
};

const statDefinitions: Record<AppRole, Array<[string, string]>> = {
  CUSTOMER: [
    ["totalBookings", "Total bookings"],
    ["pendingBookings", "Pending requests"],
    ["confirmedBookings", "Confirmed"],
    ["preparationBookings", "In preparation"],
    ["inProgressBookings", "In progress"],
    ["completedBookings", "Completed"],
    ["cancelledOrRejectedBookings", "Cancelled or declined"],
    ["paidBookings", "Paid bookings"],
    ["unpaidCompletedBookings", "Completed, awaiting payment"],
    ["totalAmountPaid", "Verified amount paid"],
  ],
  MANAGER: [
    ["assignedPackages", "Assigned packages"],
    ["activePackages", "Active packages"],
    ["totalBookings", "Total requests"],
    ["pendingBookings", "Pending requests"],
    ["confirmedBookings", "Confirmed"],
    ["preparationBookings", "In preparation"],
    ["inProgressBookings", "In progress"],
    ["completedBookings", "Completed"],
    ["rejectedOrCancelledBookings", "Rejected or cancelled"],
    ["completedAwaitingPayment", "Awaiting payment"],
    ["verifiedRevenue", "Verified revenue"],
    ["successfulTransactions", "Verified payments"],
    ["pendingPaymentAmount", "Pending payment attempts"],
  ],
  ADMIN: [
    ["totalCustomers", "Customers"],
    ["totalManagers", "Managers"],
    ["totalPackages", "Packages"],
    ["totalBookings", "Bookings"],
    ["pendingBookings", "Pending bookings"],
    ["confirmedBookings", "Confirmed"],
    ["completedBookings", "Completed"],
    ["cancelledOrRejectedBookings", "Cancelled or declined"],
    ["verifiedRevenue", "Verified revenue"],
    ["pendingPaymentAmount", "Pending payment attempts"],
  ],
};

function NavigationLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link className="dashboard-nav__link" href={href}>
      {children}
    </Link>
  );
}

function TrendChart({
  title,
  points,
  money = false,
}: {
  title: string;
  points: DashboardTrendPoint[];
  money?: boolean;
}) {
  const max = Math.max(...points.map((point) => point.value), 1);
  const coordinates = points.map((point, index) => {
    const x = points.length < 2 ? 300 : 24 + (552 * index) / (points.length - 1);
    const y = 174 - (140 * point.value) / max;
    return { ...point, x, y };
  });
  const line = coordinates.map(({ x, y }) => `${x},${y}`).join(" ");
  const labels =
    points.length > 0
      ? [
          points[0],
          points[Math.floor((points.length - 1) / 2)],
          points.at(-1),
        ].filter((point): point is DashboardTrendPoint => point !== undefined)
      : [];
  const hasData = points.some((point) => point.value > 0);

  return (
    <section className="dashboard-panel" aria-label={title}>
      <h2>{title}</h2>
      {hasData ? (
        <>
          <svg
            aria-label={`${title} line chart`}
            className="dashboard-chart"
            role="img"
            viewBox="0 0 600 205"
          >
            <line x1="24" x2="576" y1="174" y2="174" />
            <polyline points={line} />
            {coordinates.map((point) => (
              <circle cx={point.x} cy={point.y} key={point.date} r="3.5">
                <title>
                  {point.date}:{" "}
                  {money ? formatPrice(point.value) : point.value.toLocaleString()}
                </title>
              </circle>
            ))}
          </svg>
          <div className="dashboard-chart__labels" aria-hidden="true">
            {labels.map((point) => (
              <span key={point?.date}>{point?.date}</span>
            ))}
          </div>
          <ul className="sr-only">
            {points
              .filter((point) => point.value > 0)
              .map((point) => (
                <li key={point.date}>
                  {point.date}:{" "}
                  {money ? formatPrice(point.value) : point.value.toLocaleString()}
                </li>
              ))}
          </ul>
        </>
      ) : (
        <p className="dashboard-empty">No activity in this date range.</p>
      )}
    </section>
  );
}

function StatusChart({
  entries,
}: {
  entries: Array<{ status: string; count: number }>;
}) {
  const max = Math.max(...entries.map((entry) => entry.count), 1);
  return (
    <section className="dashboard-panel" aria-labelledby="dashboard-status-title">
      <h2 id="dashboard-status-title">Booking status distribution</h2>
      {entries.some((entry) => entry.count > 0) ? (
        <ul className="dashboard-status-list">
          {entries.map((entry) => (
            <li key={entry.status}>
              <div>
                <span>{statusNames[entry.status] ?? entry.status}</span>
                <strong>{entry.count}</strong>
              </div>
              <span className="dashboard-status-track">
                <span style={{ width: `${(entry.count / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dashboard-empty">No bookings have been recorded.</p>
      )}
    </section>
  );
}

function formatMetric(value: number, label: string): string {
  return label.toLowerCase().includes("revenue") ||
    label.toLowerCase().includes("amount") ||
    label.toLowerCase().includes("payment attempts")
    ? formatPrice(value)
    : value.toLocaleString();
}

function formatActivityDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-BD", { dateStyle: "medium" }).format(date);
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" className="dashboard-skeleton" role="status">
      <span className="sr-only">Loading dashboard data...</span>
      <div aria-hidden="true" className="dashboard-skeleton__cards">
        {Array.from({ length: 4 }, (_, index) => (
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
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const query = useMemo(() => {
    const params = new URLSearchParams();
    const [from, to] = appliedRange.split("|");
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params.toString();
  }, [appliedRange]);
  const loadKey = JSON.stringify({ query, refreshKey, userId });
  const isLoading = loadedKey !== loadKey;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let active = true;
    dashboardApiJson<DashboardOverviewData>(
      `/dashboard/overview${query ? `?${query}` : ""}`,
      { signal: controller.signal },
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
  }, [loadKey, query, refreshKey, userId]);

  function applyDateRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fromDate && toDate && fromDate > toDate) {
      setErrorMessage("The start date must be on or before the end date.");
      return;
    }
    setErrorMessage("");
    setAppliedRange(`${fromDate}|${toDate}`);
  }

  return (
    <section className="dashboard-shell">
      {role === "CUSTOMER" ? (
        <nav className="dashboard-nav" aria-label="Customer account">
          <NavigationLink href="/dashboard/customer/bookings">
            <CalendarDays aria-hidden="true" size={16} /> My bookings
          </NavigationLink>
          <NavigationLink href="/dashboard/customer/payments">
            <ReceiptText aria-hidden="true" size={16} /> Payments
          </NavigationLink>
          <NavigationLink href="/dashboard/customer/profile">
            <Users aria-hidden="true" size={16} /> Profile
          </NavigationLink>
        </nav>
      ) : null}

      <div className="dashboard-overview-heading">
        <div>
          <h2>Overview</h2>
          <p>Current records and verified activity from your CaterPro workspace.</p>
        </div>
        {role === "CUSTOMER" ? (
          <Link className="button" href="/packages">
            Browse packages <ArrowRight aria-hidden="true" size={16} />
          </Link>
        ) : null}
      </div>

      <form className="dashboard-date-filter" onSubmit={applyDateRange}>
        <label>
          From
          <input
            max={toDate || undefined}
            onChange={(event) => setFromDate(event.target.value)}
            type="date"
            value={fromDate}
          />
        </label>
        <label>
          To
          <input
            min={fromDate || undefined}
            onChange={(event) => setToDate(event.target.value)}
            type="date"
            value={toDate}
          />
        </label>
        <button className="button button--small" disabled={isLoading} type="submit">
          <ChartNoAxesCombined aria-hidden="true" size={15} />
          Apply range
        </button>
      </form>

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
        aria-label={`${roleTitle[role]} statistics`}
        aria-busy={isLoading}
        className="dashboard-stat-grid"
      >
        {statDefinitions[role].map(([key, label]) => (
          <article className="dashboard-stat-card" key={key}>
            <span>{label}</span>
            <strong>
              {isLoading
                ? "—"
                : formatMetric(overview?.stats[key] ?? 0, label)}
            </strong>
          </article>
        ))}
      </section>

      {isLoading ? (
        <DashboardSkeleton />
      ) : overview ? (
        <>
          <div className="dashboard-chart-grid">
            <StatusChart entries={overview.charts.bookingStatuses} />
            <TrendChart
              points={overview.charts.bookingTrends}
              title="Bookings over time"
            />
            {overview.charts.revenueTrends ? (
              <TrendChart
                money
                points={overview.charts.revenueTrends}
                title={
                  role === "CUSTOMER"
                    ? "Verified payments over time"
                    : "Verified revenue over time"
                }
              />
            ) : null}
            {overview.charts.userGrowth ? (
              <TrendChart points={overview.charts.userGrowth} title="Customer and manager growth" />
            ) : null}
            {overview.charts.popularPackages ? (
              <section className="dashboard-panel" aria-labelledby="dashboard-popular-title">
                <h2 id="dashboard-popular-title">Popular packages</h2>
                {overview.charts.popularPackages.length > 0 ? (
                  <ol className="dashboard-popular-list">
                    {overview.charts.popularPackages.map((item) => (
                      <li key={item.name}>
                        <span>{item.name}</span>
                        <strong>
                          {item.bookings}{" "}
                          {item.bookings === 1 ? "booking" : "bookings"}
                        </strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="dashboard-empty">
                    No confirmed or completed bookings in this date range.
                  </p>
                )}
              </section>
            ) : null}
          </div>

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

          {role !== "CUSTOMER" || (overview.recentPayments?.length ?? 0) > 0 ? (
            <section className="dashboard-panel dashboard-activity">
              <div className="dashboard-panel__heading">
                <h2>Recent transactions</h2>
                <Link href={`/dashboard/${role.toLowerCase()}/payments`}>
                  View payments <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              {overview.recentPayments?.length ? (
                <ul className="dashboard-activity-list">
                  {overview.recentPayments.map((payment) => (
                    <li key={payment._id}>
                      <Link href={`/dashboard/${role.toLowerCase()}/payments/${encodeURIComponent(payment._id)}`}>
                        <span>
                          <strong>{payment.transactionId}</strong>
                          <small>{formatActivityDate(payment.createdAt)}</small>
                        </span>
                        <span className="dashboard-activity-list__value">
                          <strong>{formatPrice(payment.amount)}</strong>
                          <small>{payment.paymentStatus}</small>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="dashboard-empty">No recent payment activity.</p>
              )}
            </section>
          ) : null}

          {role === "ADMIN" ? (
            <section className="dashboard-panel dashboard-activity">
              <div className="dashboard-panel__heading">
                <h2>Recent account activity</h2>
                <Link href="/dashboard/admin/users">
                  Manage users <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              {overview.recentUsers?.length ? (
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
              ) : (
                <p className="dashboard-empty">No recent account activity.</p>
              )}
            </section>
          ) : null}

          <section className="dashboard-panel dashboard-recent">
            <div className="dashboard-panel__heading">
              <h2>Recent bookings</h2>
              <Link href={`/dashboard/${role.toLowerCase()}/bookings`}>
                View all <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
            {overview.recentBookings.length > 0 ? (
              <div className="dashboard-table-wrap">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th scope="col">Reference</th>
                      <th scope="col">Event</th>
                      <th scope="col">Package</th>
                      <th scope="col">Event date</th>
                      <th scope="col">Status</th>
                      <th scope="col">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recentBookings.map((booking) => (
                      <tr key={booking._id}>
                        <td>
                          <Link
                            href={`/dashboard/${role.toLowerCase()}/bookings/${encodeURIComponent(booking._id)}`}
                          >
                            {booking.bookingReference}
                          </Link>
                        </td>
                        <td>{booking.event.title}</td>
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
        </>
      ) : (
        <p className="notice dashboard-notice">
          Dashboard data is not available. Try refreshing the page.
        </p>
      )}
    </section>
  );
}
