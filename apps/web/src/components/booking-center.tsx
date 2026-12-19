"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  dashboardPathForRole,
  type AppRole,
} from "@/lib/auth-client";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";
import {
  authenticatedApiJson,
  bookingStatusLabels,
  eventTypeLabels,
  formatBookingDate,
  progressStatusLabels,
  type Booking,
  type BookingList,
  type BookingStatus,
  type EventProgressStatus,
} from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";

const statusOptions: BookingStatus[] = [
  "PENDING",
  "CONFIRMED",
  "REJECTED",
  "CANCELLED",
  "COMPLETED",
];
const nextProgress: Partial<Record<EventProgressStatus, EventProgressStatus>> = {
  NOT_STARTED: "PREPARATION",
  PREPARATION: "IN_PROGRESS",
  IN_PROGRESS: "COMPLETED",
};

function collectionPath(role: AppRole): string {
  if (role === "ADMIN") return "/admin/bookings";
  if (role === "MANAGER") return "/manager/bookings";
  return "/bookings/my";
}

function detailPath(role: AppRole, id: string): string {
  return role === "ADMIN"
    ? `/admin/bookings/${encodeURIComponent(id)}`
    : `/bookings/${encodeURIComponent(id)}`;
}

function dashboardPath(role: AppRole): string {
  return `/dashboard/${role.toLowerCase()}/bookings`;
}

function BookingStatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span className={`booking-status booking-status--${status.toLowerCase()}`}>
      {bookingStatusLabels[status]}
    </span>
  );
}

export function BookingCenter({
  role,
  bookingId,
}: {
  role: AppRole;
  bookingId?: string;
}) {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [pagination, setPagination] = useState<BookingList["pagination"] | null>(
    null,
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [note, setNote] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [billingCity, setBillingCity] = useState("");
  const [billingPostcode, setBillingPostcode] = useState("");
  const [billingCountry, setBillingCountry] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const [isWorking, setIsWorking] = useState(false);
  const [isStartingPayment, setIsStartingPayment] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const loadKey = JSON.stringify({
    role,
    bookingId,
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
      router.replace(dashboardPathForRole(session.user.role));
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
        if (bookingId) {
          const result = await authenticatedApiJson<Booking>(
            detailPath(role, bookingId),
            { signal: controller.signal },
          );
          if (active) setBooking(result);
        } else {
          const params = new URLSearchParams({
            page: String(page),
            pageSize: "20",
            sort: role === "MANAGER" ? "eventAsc" : "createdDesc",
          });
          if (statusFilter) params.set("status", statusFilter);
          if (search) params.set("search", search);
          if (fromDate) params.set("from", fromDate);
          if (toDate) params.set("to", toDate);
          const result = await authenticatedApiJson<BookingList>(
            `${collectionPath(role)}?${params.toString()}`,
            { signal: controller.signal },
          );
          if (active) {
            setBookings(result.items);
            setPagination(result.pagination);
          }
        }
        if (active) setErrorMessage("");
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error ? error.message : "Bookings could not be loaded.",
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
    bookingId,
    loadKey,
    page,
    refreshKey,
    role,
    search,
    session,
    status,
    statusFilter,
    fromDate,
    toDate,
  ]);

  async function performAction(
    action: "accept" | "reject" | "progress" | "cancel",
    progressStatus?: EventProgressStatus,
  ) {
    if (!booking) return;
    setErrorMessage("");
    setIsWorking(true);
    try {
      const base = role === "MANAGER" ? "/manager/bookings" : "/bookings";
      const path =
        action === "progress"
          ? `${base}/${encodeURIComponent(booking._id)}/progress`
          : `${base}/${encodeURIComponent(booking._id)}/${action}`;
      const method = action === "progress" ? "PATCH" : "POST";
      const body =
        action === "progress"
          ? { progressStatus, note }
          : action === "cancel"
            ? { reason: note }
            : { note };
      const updated = await authenticatedApiJson<Booking>(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setBooking(updated);
      setNote("");
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "The booking could not be updated.",
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function startPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!booking) return;
    setErrorMessage("");
    setIsStartingPayment(true);
    try {
      const result = await authenticatedApiJson<{ redirectUrl: string }>(
        "/payments/initiate",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingId: booking._id,
            billingDetails: {
              address: billingAddress,
              city: billingCity,
              postcode: billingPostcode,
              country: billingCountry,
            },
          }),
        },
      );
      window.location.assign(result.redirectUrl);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Payment checkout could not be started.",
      );
      setIsStartingPayment(false);
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session || session.user.role !== role) {
    return <AuthSessionLoading message="Checking your access…" />;
  }

  const title =
    role === "ADMIN"
      ? "All bookings"
      : role === "MANAGER"
        ? "Assigned bookings"
        : "Your bookings";

  if (bookingId) {
    return (
      <main className="booking-page">
        <div className="booking-page__inner">
          <Link className="back-link" href={dashboardPath(role)}>
            <ArrowLeft aria-hidden="true" size={17} /> Back to bookings
          </Link>
          {isLoading ? (
            <p className="notice booking-center__notice" role="status">
              Loading booking…
            </p>
          ) : errorMessage && !booking ? (
            <p className="notice notice--error booking-center__notice" role="alert">
              {errorMessage}
            </p>
          ) : booking ? (
            <section className="booking-detail">
              <div className="booking-detail__heading">
                <div>
                  <span className="eyebrow">{booking.bookingReference}</span>
                  <h1>{booking.event.title}</h1>
                  <p>{booking.packageSnapshot.name}</p>
                </div>
                <BookingStatusBadge status={booking.status} />
              </div>

              {errorMessage && !isLoading ? (
                <p className="notice notice--error" role="alert">
                  {errorMessage}
                </p>
              ) : null}

              <div className="booking-detail__grid">
                <div className="booking-detail__section">
                  <h2>Event details</h2>
                  <dl className="booking-facts">
                    <div><dt>Type</dt><dd>{eventTypeLabels[booking.event.type]}</dd></div>
                    <div><dt>Starts</dt><dd>{formatBookingDate(booking.event.startsAt)}</dd></div>
                    <div><dt>Ends</dt><dd>{formatBookingDate(booking.event.endsAt)}</dd></div>
                    <div><dt>Guests</dt><dd>{booking.event.guestCount}</dd></div>
                    <div><dt>Location</dt><dd>{booking.event.location}</dd></div>
                    <div><dt>Progress</dt><dd>{progressStatusLabels[booking.progressStatus]}</dd></div>
                  </dl>
                  {booking.event.requirements ? (
                    <p className="booking-detail__requirements">
                      <strong>Additional requirements</strong>
                      {booking.event.requirements}
                    </p>
                  ) : null}
                </div>

                <div className="booking-detail__section">
                  <h2>Booking summary</h2>
                  <dl className="booking-facts">
                    <div><dt>Customer</dt><dd>{booking.customerContact.name}</dd></div>
                    <div><dt>Email</dt><dd>{booking.customerContact.email}</dd></div>
                    <div><dt>Phone</dt><dd>{booking.customerContact.phone}</dd></div>
                    {role === "ADMIN" ? (
                      <>
                        <div><dt>Manager</dt><dd>{booking.manager?.name ?? "Unavailable"}</dd></div>
                        <div><dt>Manager email</dt><dd>{booking.manager?.email ?? "Unavailable"}</dd></div>
                      </>
                    ) : null}
                    <div><dt>Rate per guest</dt><dd>{formatPrice(booking.pricePerPerson)}</dd></div>
                    <div><dt>Total</dt><dd>{formatPrice(booking.totalAmount)}</dd></div>
                    <div><dt>Payment</dt><dd>{booking.payment.status}</dd></div>
                  </dl>
                  {booking.managerResponse?.note ? (
                    <p className="booking-detail__requirements">
                      <strong>Manager response</strong>
                      {booking.managerResponse.note}
                    </p>
                  ) : null}
                </div>
              </div>

              {role !== "ADMIN" &&
              ((role === "CUSTOMER" && booking.status === "PENDING") ||
                (role === "MANAGER" &&
                  (booking.status === "PENDING" || booking.status === "CONFIRMED"))) ? (
                <section className="booking-actions">
                  <h2>Available actions</h2>
                  {role === "MANAGER" && booking.status === "PENDING" ? (
                    <>
                      <label className="booking-field">
                        <span>Response note <small>Optional</small></span>
                        <textarea
                          maxLength={500}
                          onChange={(event) => setNote(event.target.value)}
                          rows={3}
                          value={note}
                        />
                      </label>
                      <div className="booking-actions__buttons">
                        <button
                          className="button"
                          disabled={isWorking}
                          onClick={() => void performAction("accept")}
                          type="button"
                        >
                          <Check aria-hidden="true" size={16} /> Accept booking
                        </button>
                        <button
                          className="button button--quiet"
                          disabled={isWorking}
                          onClick={() => void performAction("reject")}
                          type="button"
                        >
                          Decline request
                        </button>
                      </div>
                    </>
                  ) : null}
                  {role === "MANAGER" &&
                  booking.status === "CONFIRMED" &&
                  nextProgress[booking.progressStatus] ? (
                    <>
                      <label className="booking-field">
                        <span>Progress note <small>Optional</small></span>
                        <textarea
                          maxLength={500}
                          onChange={(event) => setNote(event.target.value)}
                          rows={3}
                          value={note}
                        />
                      </label>
                      <button
                        className="button"
                        disabled={isWorking}
                        onClick={() =>
                          void performAction(
                            "progress",
                            nextProgress[booking.progressStatus],
                          )
                        }
                        type="button"
                      >
                        Advance to{" "}
                        {progressStatusLabels[
                          nextProgress[booking.progressStatus] ?? "COMPLETED"
                        ]}
                        <ArrowRight aria-hidden="true" size={16} />
                      </button>
                    </>
                  ) : null}
                  {role === "CUSTOMER" && booking.status === "PENDING" ? (
                    <>
                      <label className="booking-field">
                        <span>Cancellation reason <small>Optional</small></span>
                        <textarea
                          maxLength={500}
                          onChange={(event) => setNote(event.target.value)}
                          rows={3}
                          value={note}
                        />
                      </label>
                      <button
                        className="button button--quiet"
                        disabled={isWorking}
                        onClick={() => void performAction("cancel")}
                        type="button"
                      >
                        Cancel request
                      </button>
                      <p className="booking-center__hint">
                        Customers may cancel pending requests. Once confirmed,
                        contact the catering manager to discuss changes.
                      </p>
                    </>
                  ) : null}
                </section>
              ) : null}

              {role === "CUSTOMER" &&
              booking.status === "COMPLETED" &&
              (booking.payment.status === "UNPAID" ||
                booking.payment.status === "FAILED") ? (
                booking.totalAmount >= 10 && booking.totalAmount <= 500000 ? (
                  <section className="booking-actions payment-initiation">
                    <h2>Pay for this completed event</h2>
                    <p className="booking-center__hint">
                      Amount due: {formatPrice(booking.totalAmount)}. Billing
                      details are sent to SSLCommerz for this checkout and are
                      not stored in CaterPro.
                    </p>
                    <form onSubmit={(event) => void startPayment(event)}>
                      <label className="booking-field">
                        <span>Billing address</span>
                        <input
                          autoComplete="street-address"
                          maxLength={100}
                          onChange={(event) => setBillingAddress(event.target.value)}
                          required
                          value={billingAddress}
                        />
                      </label>
                      <div className="booking-form__row payment-initiation__row">
                        <label className="booking-field">
                          <span>City</span>
                          <input
                            autoComplete="address-level2"
                            maxLength={50}
                            onChange={(event) => setBillingCity(event.target.value)}
                            required
                            value={billingCity}
                          />
                        </label>
                        <label className="booking-field">
                          <span>Postcode</span>
                          <input
                            autoComplete="postal-code"
                            maxLength={20}
                            onChange={(event) => setBillingPostcode(event.target.value)}
                            required
                            value={billingPostcode}
                          />
                        </label>
                        <label className="booking-field">
                          <span>Country</span>
                          <input
                            autoComplete="country-name"
                            maxLength={50}
                            onChange={(event) => setBillingCountry(event.target.value)}
                            required
                            value={billingCountry}
                          />
                        </label>
                      </div>
                      <button
                        className="button"
                        disabled={isStartingPayment}
                        type="submit"
                      >
                        {isStartingPayment
                          ? "Connecting to SSLCommerz…"
                          : "Continue to SSLCommerz"}
                      </button>
                    </form>
                  </section>
                ) : (
                  <p className="notice booking-center__notice">
                    Online checkout supports completed bookings from BDT 10 to
                    BDT 500,000. Contact the administrator for payment options.
                  </p>
                )
              ) : null}
              {role === "CUSTOMER" &&
              booking.status === "COMPLETED" &&
              booking.payment.status === "PENDING" ? (
                <p className="notice payment-detail__pending" role="status">
                  A payment attempt is still being processed. Check its current
                  status in{" "}
                  <Link href="/dashboard/customer/payments">payment history</Link>.
                </p>
              ) : null}

              <section className="booking-history">
                <h2>Activity history</h2>
                <ol>
                  {booking.statusHistory.map((entry, index) => (
                    <li key={`${entry.occurredAt}-${index}`}>
                      <span className="booking-history__marker" />
                      <div>
                        <strong>
                          {entry.kind === "BOOKING_STATUS"
                            ? `${entry.previousValue ?? "Created"} → ${entry.newValue}`
                            : `${entry.previousValue} → ${entry.newValue}`}
                        </strong>
                        <span>
                          {formatBookingDate(entry.occurredAt)} · {entry.actorRole}
                        </span>
                        {entry.note ? <p>{entry.note}</p> : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </section>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <div className="booking-center__heading">
          <div>
            <span className="eyebrow">{role.toLowerCase()} workspace</span>
            <h1>{title}</h1>
          </div>
          {role === "CUSTOMER" ? (
            <Link className="button" href="/packages">
              Browse packages <ArrowRight aria-hidden="true" size={16} />
            </Link>
          ) : null}
        </div>

        <div className="booking-filters">
          <form onSubmit={applyFilters}>
            {role === "ADMIN" ? (
              <label className="filter-field">
                <span>Search bookings</span>
                <span className="filter-search">
                  <Search aria-hidden="true" size={15} />
                  <input
                    maxLength={100}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Reference, customer, package"
                    value={searchInput}
                  />
                </span>
              </label>
            ) : null}
            <label className="filter-field">
              <span>Booking status</span>
              <select
                onChange={(event) => {
                  setPage(1);
                  setStatusFilter(event.target.value);
                }}
                value={statusFilter}
              >
                <option value="">All statuses</option>
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {bookingStatusLabels[status]}
                  </option>
                ))}
              </select>
            </label>
            {role === "ADMIN" ? (
              <>
                <label className="filter-field">
                  <span>Event from (UTC)</span>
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
                  <span>Event to (UTC)</span>
                  <input
                    onChange={(event) => {
                      setPage(1);
                      setToDate(event.target.value);
                    }}
                    type="date"
                    value={toDate}
                  />
                </label>
                <button className="button button--small" type="submit">
                  Apply filters
                </button>
              </>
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
            Loading bookings…
          </p>
        ) : bookings.length === 0 ? (
          <p className="notice booking-center__notice">
            {role === "CUSTOMER"
              ? "No bookings yet. Choose a package to request catering for your event."
              : "No bookings match these filters."}
          </p>
        ) : (
          <>
            <div className="booking-list" aria-label="Bookings">
              {bookings.map((item) => (
                <Link
                  className="booking-list-card"
                  href={`${dashboardPath(role)}/${encodeURIComponent(item._id)}`}
                  key={item._id}
                >
                  <div className="booking-list-card__main">
                    <span className="eyebrow">{item.bookingReference}</span>
                    <h2>{item.event.title}</h2>
                    <p>{item.packageSnapshot.name} · {eventTypeLabels[item.event.type]}</p>
                  </div>
                  <div className="booking-list-card__meta">
                    <span>{formatBookingDate(item.event.startsAt)}</span>
                    <span>{item.event.guestCount} guests</span>
                    <strong>{formatPrice(item.totalAmount)}</strong>
                  </div>
                  <BookingStatusBadge status={item.status} />
                  {role === "ADMIN" ? (
                    <span className="booking-list-card__manager">
                      Manager: {item.manager?.name ?? "Unavailable"}
                    </span>
                  ) : null}
                  <ArrowRight aria-hidden="true" className="booking-list-card__arrow" size={18} />
                </Link>
              ))}
            </div>
            {pagination && pagination.totalPages > 1 ? (
              <nav className="booking-pagination" aria-label="Booking pages">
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
