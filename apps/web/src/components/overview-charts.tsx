"use client";

import { BarChart3, CalendarDays, Package, TrendingUp } from "lucide-react";
import { formatPrice } from "@/lib/packages";
import type {
  DashboardManagerBookings,
  DashboardMonthlyRevenuePoint,
  DashboardPopularPackage,
  DashboardTrendPoint,
} from "@/lib/dashboard";

const statusNames: Record<string, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
};

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) return month;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

function shortMonthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) return month;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

function dayLabel(date: string): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export function TrendChartPanel({
  title,
  description,
  points,
  money = false,
  emptyMessage = "No activity in this date range.",
  icon,
}: {
  title: string;
  description?: string;
  points: DashboardTrendPoint[];
  money?: boolean;
  emptyMessage?: string;
  icon?: "trend" | "calendar";
}) {
  const max = Math.max(...points.map((point) => point.value), 1);
  const coordinates = points.map((point, index) => {
    const x =
      points.length < 2 ? 300 : 24 + (552 * index) / Math.max(points.length - 1, 1);
    const y = 174 - (140 * point.value) / max;
    return { ...point, x, y };
  });
  const line = coordinates.map(({ x, y }) => `${x},${y}`).join(" ");
  const labels =
    points.length > 0
      ? [points[0], points[Math.floor((points.length - 1) / 2)], points.at(-1)]
      : [];
  const hasData = points.some((point) => point.value > 0);
  const Icon = icon === "calendar" ? CalendarDays : TrendingUp;

  return (
    <section className="dashboard-panel overview-chart-panel" aria-label={title}>
      <div className="overview-panel__heading">
        <div>
          <h2>{title}</h2>
          {description ? (
            <p className="dashboard-panel__description">{description}</p>
          ) : null}
        </div>
        <Icon aria-hidden="true" className="overview-panel__icon" size={19} />
      </div>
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
                  {money ? formatPrice(point.value) : formatNumber(point.value)}
                </title>
              </circle>
            ))}
          </svg>
          <div className="dashboard-chart__labels" aria-hidden="true">
            {labels.map((point, index) =>
              point ? (
                <span key={`${point.date}-${index}`}>
                  {dayLabel(point.date)}
                </span>
              ) : null,
            )}
          </div>
          <ul className="sr-only">
            {points
              .filter((point) => point.value > 0)
              .map((point) => (
                <li key={point.date}>
                  {point.date}:{" "}
                  {money ? formatPrice(point.value) : formatNumber(point.value)}
                </li>
              ))}
          </ul>
        </>
      ) : (
        <p className="dashboard-empty">{emptyMessage}</p>
      )}
    </section>
  );
}

export function StatusDistributionPanel({
  entries,
  title = "Booking status distribution",
  emptyMessage = "No bookings have been recorded.",
}: {
  entries: Array<{ status: string; count: number }>;
  title?: string;
  emptyMessage?: string;
}) {
  const max = Math.max(...entries.map((entry) => entry.count), 1);
  const hasData = entries.some((entry) => entry.count > 0);
  return (
    <section
      className="dashboard-panel overview-chart-panel"
      aria-label={title}
    >
      <div className="overview-panel__heading">
        <h2>{title}</h2>
        <BarChart3 aria-hidden="true" className="overview-panel__icon" size={19} />
      </div>
      {hasData ? (
        <ul className="dashboard-status-list">
          {entries.map((entry) => (
            <li key={entry.status}>
              <div>
                <span>{statusNames[entry.status] ?? entry.status}</span>
                <strong>{formatNumber(entry.count)}</strong>
              </div>
              <span className="dashboard-status-track">
                <span style={{ width: `${(entry.count / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dashboard-empty">{emptyMessage}</p>
      )}
    </section>
  );
}

export function MonthlyRevenuePanel({
  points,
  title = "Monthly revenue",
  description = "Verified BDT payments over the last 12 UTC months.",
}: {
  points: DashboardMonthlyRevenuePoint[];
  title?: string;
  description?: string;
}) {
  const max = Math.max(...points.map((point) => point.revenue), 1);
  const hasData = points.some((point) => point.revenue > 0);
  const width = 600;
  const height = 230;
  const left = 20;
  const right = width - 20;
  const top = 20;
  const bottom = 180;
  const step = (right - left) / Math.max(points.length, 1);
  const barWidth = Math.max(step * 0.62, 6);

  return (
    <section className="dashboard-panel overview-chart-panel" aria-label={title}>
      <div className="overview-panel__heading">
        <div>
          <h2>{title}</h2>
          <p className="dashboard-panel__description">{description}</p>
        </div>
        <BarChart3 aria-hidden="true" className="overview-panel__icon" size={19} />
      </div>
      {hasData ? (
        <>
          <svg
            aria-label={`${title} bar chart`}
            className="overview-bar-chart"
            role="img"
            viewBox={`0 0 ${width} ${height}`}
          >
            {[0, 0.5, 1].map((fraction) => {
              const y = bottom - (bottom - top) * fraction;
              return (
                <g key={fraction}>
                  <line x1={left} x2={right} y1={y} y2={y} />
                  <text x={left} y={y - 5}>
                    {formatPrice(Math.round(max * fraction))}
                  </text>
                </g>
              );
            })}
            {points.map((point, index) => {
              const barHeight = ((bottom - top) * point.revenue) / max;
              const x = left + index * step + (step - barWidth) / 2;
              return (
                <g key={point.month}>
                  <rect
                    height={barHeight}
                    rx="3"
                    width={barWidth}
                    x={x}
                    y={bottom - barHeight}
                  />
                  <text textAnchor="middle" x={x + barWidth / 2} y={bottom + 18}>
                    {shortMonthLabel(point.month)}
                  </text>
                  <title>
                    {monthLabel(point.month)}: {formatPrice(point.revenue)} from{" "}
                    {formatNumber(point.transactions)}{" "}
                    {point.transactions === 1 ? "transaction" : "transactions"}
                  </title>
                </g>
              );
            })}
          </svg>
          <ul className="sr-only">
            {points
              .filter((point) => point.revenue > 0 || point.transactions > 0)
              .map((point) => (
                <li key={point.month}>
                  {monthLabel(point.month)}: {formatPrice(point.revenue)} from{" "}
                  {formatNumber(point.transactions)}{" "}
                  {point.transactions === 1 ? "transaction" : "transactions"}
                </li>
              ))}
          </ul>
        </>
      ) : (
        <p className="dashboard-empty">
          No verified revenue has been recorded in the last 12 months.
        </p>
      )}
    </section>
  );
}

export function PopularPackagesPanel({
  items,
  title = "Most popular packages",
  emptyMessage = "No confirmed or completed bookings in this date range.",
}: {
  items: DashboardPopularPackage[];
  title?: string;
  emptyMessage?: string;
}) {
  return (
    <section className="dashboard-panel overview-chart-panel" aria-label={title}>
      <div className="overview-panel__heading">
        <h2>{title}</h2>
        <Package aria-hidden="true" className="overview-panel__icon" size={19} />
      </div>
      {items.length > 0 ? (
        <ol className="dashboard-popular-list">
          {items.map((item, index) => (
            <li key={`${item.name}-${index}`}>
              <span>
                {index + 1}. {item.name}
              </span>
              <strong>
                {formatNumber(item.bookings)}{" "}
                {item.bookings === 1 ? "booking" : "bookings"}
              </strong>
            </li>
          ))}
        </ol>
      ) : (
        <p className="dashboard-empty">{emptyMessage}</p>
      )}
    </section>
  );
}

export function BookingsPerManagerPanel({
  items,
  title = "Bookings per manager",
  emptyMessage = "No bookings have been assigned to managers yet.",
}: {
  items: DashboardManagerBookings[];
  title?: string;
  emptyMessage?: string;
}) {
  const max = Math.max(...items.map((item) => item.bookings), 1);
  return (
    <section className="dashboard-panel overview-chart-panel" aria-label={title}>
      <div className="overview-panel__heading">
        <h2>{title}</h2>
        <BarChart3 aria-hidden="true" className="overview-panel__icon" size={19} />
      </div>
      {items.length > 0 ? (
        <ul className="overview-manager-list">
          {items.map((item) => (
            <li key={item.managerId}>
              <div className="overview-manager-list__identity">
                <strong>{item.name}</strong>
                <small>{item.email || "No email on file"}</small>
              </div>
              <div className="overview-manager-list__metric">
                <span>
                  {formatNumber(item.bookings)}{" "}
                  {item.bookings === 1 ? "booking" : "bookings"}
                </span>
                <small>
                  {formatNumber(item.confirmed)} confirmed ·{" "}
                  {formatNumber(item.completed)} completed
                </small>
              </div>
              <span className="dashboard-status-track">
                <span style={{ width: `${(item.bookings / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dashboard-empty">{emptyMessage}</p>
      )}
    </section>
  );
}
