"use client";

import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { useToast } from "@/components/toast-provider";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";
import {
  bookingStatusLabels,
  formatBookingDate,
  type BookingStatus,
} from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";
import {
  paymentApiJson,
  paymentStatusLabels,
  type PaymentList,
  type PaymentRecord,
  type PaymentStatus,
} from "@/lib/payments";

const paymentStatuses: PaymentStatus[] = [
  "INITIATED",
  "PENDING",
  "SUCCESS",
  "FAILED",
  "CANCELLED",
];

const bookingPaymentStatusLabels: Record<string, string> = {
  UNPAID: "Unpaid",
  PENDING: "Pending",
  PAID: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
};

type PaymentViewerRole = "CUSTOMER" | "MANAGER" | "ADMIN";

function listEndpoint(role: PaymentViewerRole): string {
  if (role === "ADMIN") return "/admin";
  return role === "MANAGER" ? "/manager" : "/my";
}

function detailEndpoint(role: PaymentViewerRole, id: string): string {
  return role === "ADMIN"
    ? `/admin/${encodeURIComponent(id)}`
    : `/${encodeURIComponent(id)}`;
}

function dashboardPath(role: PaymentViewerRole): string {
  if (role === "ADMIN") return "/dashboard/admin/transactions";
  return `/dashboard/${role.toLowerCase()}/payments`;
}

function paymentStatusClass(status: PaymentStatus): string {
  return `payment-status payment-status--${status.toLowerCase()}`;
}

function returnNoticeClass(returnParam: string): string {
  switch (returnParam) {
    case "success":
      return "notice notice--success";
    case "failed":
      return "notice notice--error";
    case "cancelled":
      return "notice notice--warning";
    case "processing":
      return "notice notice--info";
    default:
      return "notice";
  }
}

function returnNoticeMessage(returnParam: string, paymentStatus: PaymentStatus): string {
  const backendStatus = paymentStatus.toLowerCase();
  switch (returnParam) {
    case "success":
      return backendStatus === "success"
        ? "Payment confirmed: SSLCommerz validated the transaction successfully."
        : "Callback reported success, but the backend has not yet confirmed payment. Verification may still be in progress.";
    case "failed":
      return backendStatus === "failed"
        ? "Payment failed: SSLCommerz reported the transaction as unsuccessful."
        : "Callback reported failure, but the backend payment record differs. Check the payment status badge above.";
    case "cancelled":
      return backendStatus === "cancelled"
        ? "Payment cancelled: You cancelled the SSLCommerz checkout."
        : "Callback reported cancellation, but the backend payment record differs. Check the payment status badge above.";
    case "processing":
      return backendStatus === "pending" || backendStatus === "initiated"
        ? "Payment is being verified: SSLCommerz is processing the callback."
        : "Callback reported processing, but the backend payment record differs. Check the payment status badge above.";
    default:
      return "";
  }
}

function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span className={paymentStatusClass(status)}>
      {paymentStatusLabels[status]}
    </span>
  );
}

export function PaymentCenter({
  role,
  paymentId,
  returnParam,
}: {
  role: PaymentViewerRole;
  paymentId?: string;
  returnParam?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [pagination, setPagination] = useState<PaymentList["pagination"] | null>(
    null,
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const loadKey = JSON.stringify({
    role,
    paymentId,
    page,
    search,
    statusFilter,
    fromDate,
    toDate,
    refreshKey,
  });
  const isLoading = loadedKey !== loadKey;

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
    if (status !== "authenticated" || !session || session.user.role !== role) {
      return;
    }
    const controller = new AbortController();
    let active = true;

    async function load() {
      try {
        if (paymentId) {
          const result = await paymentApiJson<PaymentRecord>(
            detailEndpoint(role, paymentId),
            { signal: controller.signal },
          );
          if (active) setPayment(result);
        } else {
          const params = new URLSearchParams({
            page: String(page),
            pageSize: "20",
            sort: "createdDesc",
          });
          if (statusFilter) params.set("status", statusFilter);
          if (search) params.set("search", search);
          if (fromDate) params.set("from", fromDate);
          if (toDate) params.set("to", toDate);
          const result = await paymentApiJson<PaymentList>(
            `${listEndpoint(role)}?${params.toString()}`,
            { signal: controller.signal },
          );
          if (active) {
            setPayments(result.items);
            setPagination(result.pagination);
          }
        }
        if (active) setErrorMessage("");
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Payment information could not be loaded.",
          );
        }
      } finally {
        if (active) setLoadedKey(loadKey);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    fromDate,
    loadKey,
    page,
    paymentId,
    refreshKey,
    role,
    search,
    session,
    status,
    statusFilter,
    toDate,
  ]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  function refreshPaymentStatus() {
    toast.info("Checking the latest payment status…");
    setRefreshKey((key) => key + 1);
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session || session.user.role !== role) {
    return <AuthSessionLoading message="Checking your access…" />;
  }

  if (paymentId) {
    return (
      <main className="booking-page">
        <div className="booking-page__inner">
          <Link className="back-link" href={dashboardPath(role)}>
            <ArrowLeft aria-hidden="true" size={17} />{" "}
            {role === "ADMIN" ? "Back to transactions" : "Back to payments"}
          </Link>
          {isLoading ? (
            <p className="notice booking-center__notice" role="status">
              Loading payment…
            </p>
          ) : errorMessage && !payment ? (
            <p className="notice notice--error booking-center__notice" role="alert">
              {errorMessage}
            </p>
          ) : payment ? (
            <section className="payment-detail">
              <div className="booking-detail__heading">
                <div>
                  <span className="eyebrow">{payment.transactionId}</span>
                  <h1>{role === "ADMIN" ? "Transaction details" : "Payment details"}</h1>
                  <p>
                    {payment.booking?.bookingReference ?? "Booking unavailable"}
                    {payment.booking?.event.title
                      ? ` · ${payment.booking.event.title}`
                      : ""}
                  </p>
                </div>
                <PaymentStatusBadge status={payment.paymentStatus} />
                {returnParam &&
                  ["success", "failed", "cancelled", "processing"].includes(
                    returnParam,
                  ) &&
                  payment && (
                    <div className={returnNoticeClass(returnParam)} role="status">
                      {returnNoticeMessage(
                        returnParam,
                        payment.paymentStatus,
                      )}
                    </div>
                  )}
              </div>
              {errorMessage ? (
                <p className="notice notice--error" role="alert">
                  {errorMessage}
                </p>
              ) : null}
              {payment.paymentStatus === "PENDING" ||
              payment.paymentStatus === "INITIATED" ? (
                <div className="notice payment-detail__pending" role="status">
                  SSLCommerz is still verifying this transaction. This page
                  reports success only after the API confirms the payment.
                </div>
              ) : null}
              <div className="booking-detail__grid">
                <div className="booking-detail__section">
                  <h2>Transaction</h2>
                  <dl className="booking-facts">
                    <div><dt>Amount</dt><dd>{formatPrice(payment.amount)}</dd></div>
                    <div><dt>Currency</dt><dd>{payment.currency}</dd></div>
                    <div><dt>Payment method</dt><dd>{payment.provider === "SSLCOMMERZ" ? "SSLCommerz" : payment.provider}</dd></div>
                    <div><dt>Transaction ID</dt><dd>{payment.transactionId}</dd></div>
                    <div><dt>Gateway reference</dt><dd>{payment.gatewayTransactionId || "Not provided"}</dd></div>
                    <div><dt>Gateway status</dt><dd>{payment.gatewayStatus || "Awaiting response"}</dd></div>
                    <div><dt>Created</dt><dd>{formatBookingDate(payment.createdAt)}</dd></div>
                    {payment.completedAt ? (
                      <div><dt>Processed</dt><dd>{formatBookingDate(payment.completedAt)}</dd></div>
                    ) : null}
                  </dl>
                </div>
                <div className="booking-detail__section">
                  <h2>Booking</h2>
                  <dl className="booking-facts">
                    <div><dt>Package</dt><dd>{payment.booking?.packageSnapshot.name ?? "Unavailable"}</dd></div>
                    <div><dt>Reference</dt><dd>{payment.booking?.bookingReference ?? "Unavailable"}</dd></div>
                    <div>
                      <dt>Booking status</dt>
                      <dd>
                        {payment.booking?.status
                          ? (bookingStatusLabels[payment.booking.status as BookingStatus] ??
                            payment.booking.status)
                          : "Unavailable"}
                      </dd>
                    </div>
                    <div>
                      <dt>Booking payment status</dt>
                      <dd>
                        {payment.booking?.paymentStatus
                          ? (bookingPaymentStatusLabels[payment.booking.paymentStatus] ??
                            payment.booking.paymentStatus)
                          : "Unavailable"}
                      </dd>
                    </div>
                    {role === "ADMIN" ? (
                      <>
                        <div><dt>Customer</dt><dd>{payment.customer?.name ?? "Unavailable"}</dd></div>
                        <div><dt>Customer email</dt><dd>{payment.customer?.email ?? "Unavailable"}</dd></div>
                        <div><dt>Manager</dt><dd>{payment.manager?.name ?? "Unavailable"}</dd></div>
                        <div><dt>Manager email</dt><dd>{payment.manager?.email ?? "Unavailable"}</dd></div>
                      </>
                    ) : role === "MANAGER" ? (
                      <>
                        <div><dt>Customer</dt><dd>{payment.customer?.name ?? "Unavailable"}</dd></div>
                        <div><dt>Customer email</dt><dd>{payment.customer?.email ?? "Unavailable"}</dd></div>
                      </>
                    ) : null}
                  </dl>
                </div>
              </div>
              {payment.failureReason ? (
                <p className="notice notice--error">{payment.failureReason}</p>
              ) : null}
              <div className="payment-detail__actions">
                {payment.booking?._id ? (
                  <Link
                    className="button button--quiet"
                    href={`/dashboard/${role.toLowerCase()}/bookings/${encodeURIComponent(payment.booking._id)}`}
                  >
                    View booking
                  </Link>
                ) : null}
                {payment.paymentStatus === "PENDING" ||
                payment.paymentStatus === "INITIATED" ? (
                  <button
                    className="button"
                    disabled={isLoading}
                    onClick={refreshPaymentStatus}
                    type="button"
                  >
                    <RefreshCw aria-hidden="true" size={16} />
                    Check payment status
                  </button>
                ) : null}
                {role === "CUSTOMER" &&
                payment.booking?.status === "COMPLETED" &&
                (payment.paymentStatus === "FAILED" ||
                  payment.paymentStatus === "CANCELLED") ? (
                  <Link
                    className="button"
                    href={`/dashboard/customer/bookings/${encodeURIComponent(payment.booking._id)}`}
                  >
                    Retry payment <ArrowRight aria-hidden="true" size={16} />
                  </Link>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      </main>
    );
  }

  const title =
    role === "ADMIN"
      ? "All transactions"
      : role === "MANAGER"
        ? "Payments for assigned bookings"
        : "Your payments";
  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <div className="booking-center__heading">
          <div>
            <span className="eyebrow">
              {role === "ADMIN"
                ? "Administrator workspace"
                : role === "MANAGER"
                  ? "Manager workspace"
                  : "Customer workspace"}
            </span>
            <h1>{title}</h1>
            {role === "ADMIN" ? (
              <p>
                Search by transaction reference and filter by status or date to
                review customer and manager payment records. Successful
                transactions are server-verified; pending, failed, and
                cancelled attempts remain visible for auditing.
              </p>
            ) : null}
          </div>
          {role === "ADMIN" ? (
            <a className="button button--quiet button--small" href="#payments-overview-summary-title">
              Revenue summary
            </a>
          ) : null}
        </div>
        <div className="booking-filters">
          <form onSubmit={applyFilters}>
            {role === "ADMIN" ? (
              <label className="filter-field">
                <span>Search transaction ID</span>
                <span className="filter-search">
                  <Search aria-hidden="true" size={15} />
                  <input
                    maxLength={100}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Feastora or gateway ID"
                    value={searchInput}
                  />
                </span>
              </label>
            ) : null}
            <label className="filter-field">
              <span>Payment status</span>
              <select
                onChange={(event) => {
                  setPage(1);
                  setStatusFilter(event.target.value);
                }}
                value={statusFilter}
              >
                <option value="">All statuses</option>
                {paymentStatuses.map((status) => (
                  <option key={status} value={status}>
                    {paymentStatusLabels[status]}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>Created from (UTC)</span>
              <input
                onChange={(event) => {
                  setPage(1);
                  setFromDate(event.target.value);
                }}
                type="date"
                value={fromDate}
              />
            </label>
            <label className="filter-field">
              <span>Created to (UTC)</span>
              <input
                onChange={(event) => {
                  setPage(1);
                  setToDate(event.target.value);
                }}
                type="date"
                value={toDate}
              />
            </label>
            {role !== "CUSTOMER" ? (
              <button className="button button--small" type="submit">
                Apply filters
              </button>
            ) : null}
          </form>
        </div>

        {errorMessage ? (
          <p className="notice notice--error booking-center__notice" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {isLoading ? (
          <p className="notice booking-center__notice" role="status">
            Loading payments…
          </p>
        ) : payments.length === 0 ? (
          <p className="notice booking-center__notice">
            {role === "CUSTOMER"
              ? "No payments yet. Completed bookings can be paid from their detail pages."
              : role === "MANAGER"
                ? "No payment records match your assigned bookings."
                : "No transactions match these filters."}
          </p>
        ) : (
          <>
            <div className="payment-list" aria-label="Payments">
              {payments.map((item) => (
                <Link
                  className="payment-list-card"
                  href={`${dashboardPath(role)}/${encodeURIComponent(item._id)}`}
                  key={item._id}
                >
                  <div className="payment-list-card__main">
                    <span className="eyebrow">
                      {item.booking?.bookingReference ?? item.transactionId}
                    </span>
                    <h2>{item.booking?.event.title ?? "Booking unavailable"}</h2>
                    <p>{item.booking?.packageSnapshot.name ?? "SSLCommerz transaction"}</p>
                  </div>
                  <div className="payment-list-card__meta">
                    <span>{formatBookingDate(item.createdAt)}</span>
                    <strong>{formatPrice(item.amount)}</strong>
                  </div>
                  <PaymentStatusBadge status={item.paymentStatus} />
                  {role !== "CUSTOMER" ? (
                    <span className="payment-list-card__manager">
                      Customer: {item.customer?.name ?? "Unavailable"}
                      {item.customer?.email ? ` · ${item.customer.email}` : ""}
                      {role === "ADMIN"
                        ? ` · Manager: ${item.manager?.name ?? "Unavailable"}${item.manager?.email ? ` (${item.manager.email})` : ""}`
                        : ""}
                      {` · Method: ${item.provider === "SSLCOMMERZ" ? "SSLCommerz" : item.provider}`}
                    </span>
                  ) : null}
                  <ArrowRight
                    aria-hidden="true"
                    className="booking-list-card__arrow"
                    size={18}
                  />
                </Link>
              ))}
            </div>
            {pagination && pagination.totalPages > 1 ? (
              <nav className="booking-pagination" aria-label="Payment pages">
                <button
                  className="button button--quiet button--small"
                  disabled={page <= 1 || isLoading}
                  onClick={() => setPage((value) => value - 1)}
                  type="button"
                >
                  Previous
                </button>
                <span>
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  className="button button--quiet button--small"
                  disabled={page >= pagination.totalPages || isLoading}
                  onClick={() => setPage((value) => value + 1)}
                  type="button"
                >
                  Next
                </button>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
