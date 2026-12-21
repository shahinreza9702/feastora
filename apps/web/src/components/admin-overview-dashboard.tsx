"use client";

import {
  ArrowRight,
  Banknote,
  CalendarDays,
  Download,
  Package,
  RefreshCw,
  ShoppingBag,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  BookingsPerManagerPanel,
  MonthlyRevenuePanel,
  PopularPackagesPanel,
  StatusDistributionPanel,
  TrendChartPanel,
} from "@/components/overview-charts";
import {
  dashboardApiJson,
  type DashboardOverviewData,
} from "@/lib/dashboard";
import { formatBookingDate, bookingStatusLabels } from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";
import { paymentStatusLabel } from "@/lib/payments";

type Preset =
  | "today"
  | "last7"
  | "last30"
  | "last90"
  | "thisMonth"
  | "lastMonth"
  | "custom";

interface DateRange {
  from: string;
  to: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

const presetOptions: Array<{ value: Preset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "last7", label: "Last 7 days" },
  { value: "last30", label: "Last 30 days" },
  { value: "last90", label: "Last 90 days" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "custom", label: "Custom range" },
];

function utcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function inclusiveDayCount(range: DateRange): number {
  const from = new Date(`${range.from}T00:00:00.000Z`).getTime();
  const to = new Date(`${range.to}T00:00:00.000Z`).getTime();
  return Math.round((to - from) / DAY_MS) + 1;
}

function utcDateRange(
  preset: Exclude<Preset, "custom">,
  now = new Date(),
): DateRange {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayDate = new Date(today);
  if (preset === "today") {
    return {
      from: utcDateString(todayDate),
      to: utcDateString(todayDate),
    };
  }
  if (preset === "last7" || preset === "last30" || preset === "last90") {
    const days = preset === "last7" ? 7 : preset === "last30" ? 30 : 90;
    return {
      from: utcDateString(new Date(today - (days - 1) * DAY_MS)),
      to: utcDateString(todayDate),
    };
  }
  if (preset === "thisMonth") {
    return {
      from: utcDateString(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))),
      to: utcDateString(todayDate),
    };
  }
  const previousMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
  );
  return {
    from: utcDateString(previousMonth),
    to: utcDateString(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0))),
  };
}

function numberFormat(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function dateFormat(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function statusLabel(status: string): string {
  return (
    bookingStatusLabels[status as keyof typeof bookingStatusLabels] ?? status
  );
}

function exportCsv(data: DashboardOverviewData, rangeLabel: string): void {
  const stats = data.stats;
  const lines: string[][] = [
    ["Feastora Platform Overview"],
    ["Selected date range (UTC)", rangeLabel],
    [],
    ["Platform summary", "Value"],
    ["Total Registered Customers", String(stats.totalRegisteredCustomers ?? 0)],
    ["Total Catering Managers", String(stats.totalCateringManagers ?? 0)],
    ["Total Catering Packages", String(stats.totalCateringPackages ?? 0)],
    ["Total Bookings", String(stats.totalBookings ?? 0)],
    ["Total Completed Events", String(stats.totalCompletedEvents ?? 0)],
    ["Total Revenue Received (BDT)", String(stats.totalRevenueReceived ?? 0)],
    ["Successful Transactions", String(stats.successfulTransactions ?? 0)],
    [
      "Completed Events Awaiting Payment",
      String(stats.completedEventsAwaitingPayment ?? 0),
    ],
    [],
    ["Monthly revenue (last 12 UTC months)"],
    ["Month", "Revenue (BDT)", "Successful transactions"],
    ...(data.charts.monthlyRevenue ?? []).map((point) => [
      point.month,
      String(point.revenue),
      String(point.transactions),
    ]),
    [],
    ["Bookings by manager"],
    ["Manager", "Email", "Bookings", "Confirmed", "Completed"],
    ...(data.charts.bookingsByManager ?? []).map((manager) => [
      manager.name,
      manager.email,
      String(manager.bookings),
      String(manager.confirmed),
      String(manager.completed),
    ]),
    [],
    ["Booking status distribution"],
    ["Status", "Bookings"],
    ...data.charts.bookingStatuses.map((entry) => [
      statusLabel(entry.status),
      String(entry.count),
    ]),
    [],
    ["Most popular packages"],
    ["Package", "Bookings"],
    ...(data.charts.popularPackages ?? []).map((item) => [
      item.name,
      String(item.bookings),
    ]),
  ];
  const csv = lines
    .map((line) =>
      line.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","),
    )
    .join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `feastora-platform-overview-${rangeLabel.replaceAll(" ", "-")}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function StatCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <article className="admin-overview-stat">
      <span className="admin-overview-stat__icon" aria-hidden="true">
        {icon}
      </span>
      <p>{label}</p>
      <strong>{value}</strong>
      {detail ? <small>{detail}</small> : null}
    </article>
  );
}

function AdminOverviewLoading() {
  return (
    <div aria-busy="true" className="admin-overview-loading" role="status">
      <span className="sr-only">Loading platform overview…</span>
      <div aria-hidden="true" className="admin-overview-loading__cards">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="admin-overview-loading__card" key={index} />
        ))}
      </div>
      <div aria-hidden="true" className="admin-overview-loading__charts">
        <div className="admin-overview-loading__chart" />
        <div className="admin-overview-loading__chart" />
      </div>
    </div>
  );
}

export function AdminOverviewDashboard() {
  const currentDate = useMemo(() => new Date(), []);
  const initialRange = useMemo(
    () => utcDateRange("today", currentDate),
    [currentDate],
  );
  const [preset, setPreset] = useState<Preset>("today");
  const [draftFrom, setDraftFrom] = useState(initialRange.from);
  const [draftTo, setDraftTo] = useState(initialRange.to);
  const [appliedRange, setAppliedRange] = useState<DateRange>(initialRange);
  const [filterError, setFilterError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (appliedRange.from) params.set("from", appliedRange.from);
    if (appliedRange.to) params.set("to", appliedRange.to);
    return params.toString();
  }, [appliedRange]);
  const requestKey = `${query}|${refreshKey}`;

  const [result, setResult] = useState<{
    key: string;
    data?: DashboardOverviewData;
    error?: string;
  }>();
  const isLoading = result?.key !== requestKey;
  const data = result?.key === requestKey ? result.data ?? null : null;
  const errorMessage = result?.key === requestKey ? result.error ?? "" : "";

  useEffect(() => {
    const controller = new AbortController();
    void dashboardApiJson<DashboardOverviewData>(
      `/dashboard/overview${query ? `?${query}` : ""}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then((response) => {
        setResult({ key: requestKey, data: response });
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        setResult({
          key: requestKey,
          error:
            requestError instanceof Error
              ? requestError.message
              : "Platform overview data could not be loaded.",
        });
      });
    return () => controller.abort();
  }, [query, requestKey]);

  function choosePreset(nextPreset: Preset): void {
    setPreset(nextPreset);
    setFilterError("");
    if (nextPreset === "custom") return;
    const range = utcDateRange(nextPreset, currentDate);
    setDraftFrom(range.from);
    setDraftTo(range.to);
    setAppliedRange(range);
  }

  function applyCustomRange(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!draftFrom && !draftTo) {
      const todayRange = utcDateRange("today", currentDate);
      setFilterError("");
      setPreset("today");
      setDraftFrom(todayRange.from);
      setDraftTo(todayRange.to);
      setAppliedRange(todayRange);
      return;
    }
    if (!draftFrom || !draftTo) {
      setFilterError("Select both a start date and an end date.");
      return;
    }
    if (draftFrom > draftTo) {
      setFilterError("The start date must be on or before the end date.");
      return;
    }
    if (inclusiveDayCount({ from: draftFrom, to: draftTo }) > MAX_RANGE_DAYS) {
      setFilterError(
        `Choose a date range of ${MAX_RANGE_DAYS} days or fewer.`,
      );
      return;
    }
    setFilterError("");
    setPreset("custom");
    setAppliedRange({ from: draftFrom, to: draftTo });
  }

  const selectedRangeLabel = `${dateFormat(appliedRange.from)} - ${dateFormat(appliedRange.to)}`;
  const rangeDraftChanged =
    draftFrom !== appliedRange.from || draftTo !== appliedRange.to;
  const canApplyRange =
    !isLoading &&
    (preset === "custom" || rangeDraftChanged || (!draftFrom && !draftTo));
  const stats = data?.stats ?? {};
  const awaitingPayments = data?.awaitingPayments ?? [];
  const awaitingPaymentTotal =
    stats.completedEventsAwaitingPayment ?? stats.awaitingPaymentBookings ?? 0;
  const recentBookings = data?.recentBookings ?? [];
  const recentPayments = data?.recentPayments ?? [];

  return (
    <main aria-busy={isLoading} className="admin-overview">
      <header className="admin-overview-header">
        <div>
          <span className="eyebrow">Administrator workspace</span>
          <h1>Platform overview</h1>
          <p>
            Monitor customers, managers, packages, bookings, and verified
            revenue across Feastora.
          </p>
        </div>
        <div className="admin-overview-header__actions">
          <button
            className="button button--quiet button--small"
            disabled={isLoading}
            onClick={() => setRefreshKey((key) => key + 1)}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} />
            Refresh
          </button>
          <button
            className="button button--small"
            disabled={!data}
            onClick={() => data && exportCsv(data, selectedRangeLabel)}
            type="button"
          >
            <Download aria-hidden="true" size={15} />
            Export CSV
          </button>
        </div>
      </header>

      <section className="admin-overview-filters" aria-label="Overview date range">
        <div
          aria-label="Preset date ranges"
          className="admin-overview-filter__presets"
          role="group"
        >
          {presetOptions.map((option) => (
            <button
              aria-pressed={preset === option.value}
              className={preset === option.value ? "is-active" : ""}
              key={option.value}
              onClick={() => choosePreset(option.value)}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
        <form className="admin-overview-filter__controls" onSubmit={applyCustomRange}>
          <label>
            <span>From (UTC)</span>
            <input
              max={draftTo || undefined}
              onChange={(event) => setDraftFrom(event.target.value)}
              type="date"
              value={draftFrom}
            />
          </label>
          <label>
            <span>To (UTC)</span>
            <input
              min={draftFrom || undefined}
              onChange={(event) => setDraftTo(event.target.value)}
              type="date"
              value={draftTo}
            />
          </label>
          <button
            className="button button--small"
            disabled={!canApplyRange}
            type="submit"
          >
            <CalendarDays aria-hidden="true" size={15} />
            Apply range
          </button>
          <span className="admin-overview-filter__selected">
            Selected range: <strong>{selectedRangeLabel}</strong>
          </span>
        </form>
        {filterError ? (
          <p className="admin-overview-filter__error" role="alert">
            {filterError}
          </p>
        ) : null}
        <p className="admin-overview-footnote">
          Date filters use UTC calendar days and can span up to {MAX_RANGE_DAYS}{" "}
          days. The overview defaults to today (UTC); clear both dates and
          apply to return to today, or select &quot;Custom range&quot; to apply
          new dates.
        </p>
      </section>

      {errorMessage ? (
        <section className="admin-overview-error" role="alert">
          <div>
            <strong>Overview data could not be loaded</strong>
            <p>{errorMessage}</p>
          </div>
          <button
            className="button button--small"
            onClick={() => setRefreshKey((key) => key + 1)}
            type="button"
          >
            Try again
          </button>
        </section>
      ) : isLoading || !data ? (
        <AdminOverviewLoading />
      ) : (
        <>
          <section
            aria-labelledby="admin-summary-title"
            className="admin-overview-section"
          >
            <div className="admin-overview-section__heading">
              <div>
                <span>Platform summary</span>
                <h2 id="admin-summary-title">At a glance</h2>
              </div>
              <small>{selectedRangeLabel}</small>
            </div>
            <div className="admin-overview-stats">
              <StatCard
                detail="Customer accounts"
                icon={<Users size={18} />}
                label="Total Registered Customers"
                value={numberFormat(stats.totalRegisteredCustomers ?? 0)}
              />
              <StatCard
                detail="Manager accounts"
                icon={<Users size={18} />}
                label="Total Catering Managers"
                value={numberFormat(stats.totalCateringManagers ?? 0)}
              />
              <StatCard
                detail="Active, non-archived packages"
                icon={<Package size={18} />}
                label="Total Catering Packages"
                value={numberFormat(stats.totalCateringPackages ?? 0)}
              />
              <StatCard
                detail="All booking requests"
                icon={<ShoppingBag size={18} />}
                label="Total Bookings"
                value={numberFormat(stats.totalBookings ?? 0)}
              />
              <StatCard
                detail="Events marked completed"
                icon={<CalendarDays size={18} />}
                label="Total Completed Events"
                value={numberFormat(stats.totalCompletedEvents ?? 0)}
              />
              <StatCard
                detail="Verified successful BDT payments"
                icon={<Banknote size={18} />}
                label="Total Revenue Received"
                value={formatPrice(stats.totalRevenueReceived ?? 0)}
              />
            </div>
          </section>

          <section
            aria-labelledby="admin-payments-title"
            className="admin-overview-section"
          >
            <div className="admin-overview-section__heading">
              <div>
                <span>Payments and requests</span>
                <h2 id="admin-payments-title">Revenue and booking health</h2>
              </div>
            </div>
            <div className="admin-overview-stats admin-overview-stats--secondary">
              <StatCard
                detail="Successful provider-verified payments"
                icon={<Banknote size={18} />}
                label="Successful Transactions"
                value={numberFormat(stats.successfulTransactions ?? 0)}
              />
              <StatCard
                detail="Completed events without verified payment"
                icon={<CalendarDays size={18} />}
                label="Completed Events Awaiting Payment"
                value={numberFormat(awaitingPaymentTotal)}
              />
              <StatCard
                detail="Booking requests not yet answered"
                icon={<ShoppingBag size={18} />}
                label="Pending Booking Requests"
                value={numberFormat(stats.pendingRequests ?? stats.pendingBookings ?? 0)}
              />
              <StatCard
                detail="Initiated or pending payment attempts"
                icon={<Banknote size={18} />}
                label="Pending Payment Attempts"
                value={formatPrice(stats.pendingPaymentAmount ?? 0)}
              />
            </div>
          </section>

          <section
            aria-label="Platform analytics charts"
            className="admin-overview-chart-grid"
          >
            <MonthlyRevenuePanel points={data.charts.monthlyRevenue ?? []} />
            <TrendChartPanel
              description="Booking requests created per day in the selected range."
              icon="trend"
              points={data.charts.bookingTrends}
              title="Bookings over time"
            />
            <TrendChartPanel
              description="Verified BDT payments received per day in the selected range."
              icon="trend"
              money
              points={data.charts.revenueTrends ?? []}
              title="Revenue received over time"
            />
            <StatusDistributionPanel entries={data.charts.bookingStatuses} />
            <PopularPackagesPanel items={data.charts.popularPackages ?? []} />
            <BookingsPerManagerPanel items={data.charts.bookingsByManager ?? []} />
          </section>

          <section
            aria-labelledby="admin-awaiting-title"
            className="admin-overview-section"
          >
            <div className="admin-overview-section__heading">
              <div>
                <span>Needs attention</span>
                <h2 id="admin-awaiting-title">Completed events awaiting payment</h2>
              </div>
              <Link className="button button--quiet button--small" href="/dashboard/admin/bookings">
                Open bookings <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
            {awaitingPayments.length > 0 ? (
              <div className="admin-overview-panel">
                <div className="admin-overview-table-wrap">
                  <table className="admin-overview-table">
                    <thead>
                      <tr>
                        <th scope="col">Reference</th>
                        <th scope="col">Customer</th>
                        <th scope="col">Event</th>
                        <th scope="col">Event date</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {awaitingPayments.map((booking) => (
                        <tr key={booking._id}>
                          <td>
                            <Link
                              href={`/dashboard/admin/bookings/${encodeURIComponent(booking._id)}`}
                            >
                              {booking.bookingReference}
                            </Link>
                          </td>
                          <td>
                            {booking.customerContact?.name || "Customer"}
                            <small className="admin-overview-table__subtext">
                              {booking.customerContact?.email ?? ""}
                            </small>
                          </td>
                          <td>{booking.event.title}</td>
                          <td>{formatBookingDate(booking.event.startsAt)}</td>
                          <td>{formatPrice(booking.totalAmount)}</td>
                          <td>
                            <Link
                              href={`/dashboard/admin/bookings/${encodeURIComponent(booking._id)}`}
                            >
                              View booking
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {awaitingPaymentTotal > awaitingPayments.length ? (
                  <p className="admin-overview-footnote">
                    Showing the {awaitingPayments.length} most recent of{" "}
                    {numberFormat(awaitingPaymentTotal)} completed events awaiting
                    payment.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="notice">
                No completed events are awaiting payment.
              </p>
            )}
          </section>

          <div className="admin-overview-reports">
            <section
              aria-label="Recent bookings"
              className="admin-overview-panel"
            >
              <div className="admin-overview-panel__heading">
                <h2>Recent bookings</h2>
                <Link href="/dashboard/admin/bookings">
                  View all <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              {recentBookings.length > 0 ? (
                <div className="admin-overview-table-wrap">
                  <table className="admin-overview-table">
                    <thead>
                      <tr>
                        <th scope="col">Reference</th>
                        <th scope="col">Event</th>
                        <th scope="col">Customer</th>
                        <th scope="col">Status</th>
                        <th scope="col">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentBookings.map((booking) => (
                        <tr key={booking._id}>
                          <td>
                            <Link
                              href={`/dashboard/admin/bookings/${encodeURIComponent(booking._id)}`}
                            >
                              {booking.bookingReference}
                            </Link>
                          </td>
                          <td>{booking.event.title}</td>
                          <td>{booking.customerContact?.name || "Customer"}</td>
                          <td>{statusLabel(booking.status)}</td>
                          <td>{formatPrice(booking.totalAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="dashboard-empty">
                  No bookings have been recorded yet.
                </p>
              )}
            </section>

            <section
              aria-label="Recent transactions"
              className="admin-overview-panel"
            >
              <div className="admin-overview-panel__heading">
                <h2>Recent transactions</h2>
                <Link href="/dashboard/admin/transactions">
                  View all <ArrowRight aria-hidden="true" size={15} />
                </Link>
              </div>
              {recentPayments.length > 0 ? (
                <div className="admin-overview-table-wrap">
                  <table className="admin-overview-table">
                    <thead>
                      <tr>
                        <th scope="col">Transaction</th>
                        <th scope="col">Created</th>
                        <th scope="col">Status</th>
                        <th scope="col">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentPayments.map((payment) => (
                        <tr key={payment._id}>
                          <td>
                            <Link
                              href={`/dashboard/admin/transactions/${encodeURIComponent(payment._id)}`}
                            >
                              {payment.transactionId}
                            </Link>
                          </td>
                          <td>{formatBookingDate(payment.createdAt)}</td>
                          <td>{paymentStatusLabel(payment.paymentStatus)}</td>
                          <td>{formatPrice(payment.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="dashboard-empty">
                  No payment transactions have been recorded yet.
                </p>
              )}
            </section>
          </div>

          <p className="admin-overview-footnote">
            Summary counts reflect current database records. Revenue includes
            only successful, provider-verified BDT payments; completed events
            awaiting payment are counted separately. Date-bounded charts use UTC.
          </p>
        </>
      )}
    </main>
  );
}
