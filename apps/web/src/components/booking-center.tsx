"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  Search,
  ShieldAlert,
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
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast-provider";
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

interface BookingReview {
  rating: number;
  comment: string;
  createdAt: string;
}

interface ReviewEligibility {
  bookingId: string;
  eligible: boolean;
  review: BookingReview | null;
}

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
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [issueNote, setIssueNote] = useState("");
  const [issueError, setIssueError] = useState("");
  const [isUpdatingIssue, setIsUpdatingIssue] = useState(false);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [pagination, setPagination] = useState<BookingList["pagination"] | null>(
    null,
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [issueFilter, setIssueFilter] = useState("");
  const [managerFilter, setManagerFilter] = useState("");
  const [managers, setManagers] = useState<
    Array<{ id: string; name: string; email: string }>
  >([]);
  const [reviewEligibility, setReviewEligibility] =
    useState<ReviewEligibility | null>(null);
  const [reviewRating, setReviewRating] = useState("5");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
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
    paymentStatusFilter,
    issueFilter,
    managerFilter,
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
    if (role !== "ADMIN" || status !== "authenticated" || session?.user.role !== "ADMIN") {
      return;
    }
    const controller = new AbortController();
    void authenticatedApiJson<{
      items: Array<{ id: string; name: string; email: string }>;
    }>("/admin/users?role=MANAGER&page=1&pageSize=50", {
      signal: controller.signal,
    })
      .then((result) => setManagers(result.items))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setErrorMessage(
            error instanceof Error ? error.message : "Managers could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [role, session, status]);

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
          if (active) {
            setBooking(result);
            setIssueNote(result.issueNote ?? "");
            setIssueError("");
          }
        } else {
          const params = new URLSearchParams({
            page: String(page),
            pageSize: "20",
            sort: role === "MANAGER" ? "eventAsc" : "createdDesc",
          });
          if (statusFilter) params.set("status", statusFilter);
          if (paymentStatusFilter) params.set("paymentStatus", paymentStatusFilter);
          if (issueFilter) params.set("issue", issueFilter);
          if (managerFilter) params.set("managerId", managerFilter);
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
    issueFilter,
    managerFilter,
    paymentStatusFilter,
    refreshKey,
    role,
    search,
    session,
    status,
    statusFilter,
    fromDate,
    toDate,
  ]);

  useEffect(() => {
    if (
      role !== "CUSTOMER" ||
      status !== "authenticated" ||
      !booking ||
      booking.status !== "COMPLETED" ||
      booking.payment.status !== "PAID"
    ) {
      return;
    }
    const controller = new AbortController();
    void authenticatedApiJson<ReviewEligibility>(
      `/reviews/booking/${encodeURIComponent(booking._id)}`,
      { signal: controller.signal },
    )
      .then((result) =>
        setReviewEligibility({ ...result, bookingId: booking._id }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setReviewError(
            error instanceof Error ? error.message : "Review status could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [booking, role, status]);

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!booking) return;
    setIsSubmittingReview(true);
    setReviewError("");
    try {
      const result = await authenticatedApiJson<ReviewEligibility>("/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking._id,
          rating: Number(reviewRating),
          comment: reviewComment,
        }),
      });
      setReviewEligibility({ ...result, bookingId: booking._id });
      setReviewComment("");
      toast.success("Thanks! Your review has been published.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Review could not be submitted.";
      setReviewError(message);
      toast.error(message);
    } finally {
      setIsSubmittingReview(false);
    }
  }

  async function updateIssue(status: "OPEN" | "RESOLVED") {
    if (!booking) return;
    setIssueError("");
    if (status === "OPEN" && issueNote.trim().length < 3) {
      const message = "Describe the reported issue or fraud concern (at least 3 characters).";
      setIssueError(message);
      toast.error(message);
      return;
    }
    setIsUpdatingIssue(true);
    try {
      const updated = await authenticatedApiJson<Booking>(
        `/admin/bookings/${encodeURIComponent(booking._id)}/issue`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, note: issueNote.trim() }),
        },
      );
      setBooking(updated);
      const message =
        status === "RESOLVED"
          ? "Issue marked as resolved."
          : "Issue report saved and marked open.";
      toast.success(message);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The issue review could not be saved.";
      setIssueError(message);
      toast.error(message);
    } finally {
      setIsUpdatingIssue(false);
    }
  }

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
      setCancelConfirmOpen(false);
      setRefreshKey((key) => key + 1);
      const successMessage =
        action === "accept"
          ? "Booking confirmed. The customer has been notified."
          : action === "reject"
            ? "Booking request declined. The customer has been notified."
            : action === "progress"
              ? `Event progress updated to ${progressStatusLabels[updated.progressStatus].toLowerCase()}.`
              : "Booking request cancelled.";
      toast.success(successMessage);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The booking could not be updated.";
      setErrorMessage(message);
      toast.error(message);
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
      const message =
        error instanceof Error ? error.message : "Payment checkout could not be started.";
      setErrorMessage(message);
      toast.error(message);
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

              {role === "ADMIN" ? (
                <section className="booking-actions issue-review" aria-label="Reported issue review">
                  <h2>
                    <ShieldAlert aria-hidden="true" size={18} /> Issue and fraud review
                  </h2>
                  <p>
                    Record a reported concern or fraud flag for this booking, or
                    document how an existing issue was resolved.
                  </p>
                  <span
                    className={`issue-review__status${
                      booking.issueStatus === "OPEN"
                        ? " issue-review__status--open"
                        : booking.issueStatus === "RESOLVED"
                          ? " issue-review__status--resolved"
                          : ""
                    }`}
                  >
                    {booking.issueStatus === "OPEN"
                      ? "Issue open"
                      : booking.issueStatus === "RESOLVED"
                        ? "Issue resolved"
                        : "No issue recorded"}
                  </span>
                  {booking.issueNote ? (
                    <p className="issue-review__note">{booking.issueNote}</p>
                  ) : null}
                  <label className="booking-field">
                    <span>
                      Review note{" "}
                      <small>Required when marking an issue open</small>
                    </span>
                    <textarea
                      maxLength={1000}
                      onChange={(event) => setIssueNote(event.target.value)}
                      placeholder="Describe the reported issue, fraud concern, or resolution."
                      rows={3}
                      value={issueNote}
                    />
                  </label>
                  {issueError ? (
                    <p className="notice notice--error" role="alert">
                      {issueError}
                    </p>
                  ) : null}
                  <div className="issue-review__actions">
                    <button
                      className="button button--small"
                      disabled={isUpdatingIssue}
                      onClick={() => void updateIssue("OPEN")}
                      type="button"
                    >
                      {isUpdatingIssue ? "Saving…" : "Mark issue open"}
                    </button>
                    <button
                      className="button button--quiet button--small"
                      disabled={isUpdatingIssue}
                      onClick={() => void updateIssue("RESOLVED")}
                      type="button"
                    >
                      Mark resolved
                    </button>
                  </div>
                </section>
              ) : null}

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
                        onClick={() => setCancelConfirmOpen(true)}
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
                      not stored in Feastora.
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
              {role === "CUSTOMER" &&
              booking.status === "COMPLETED" &&
              booking.payment.status === "PAID" ? (
                <section className="booking-actions booking-review">
                  <h2>Share your experience</h2>
                  {reviewError ? (
                    <p className="notice notice--error" role="alert">{reviewError}</p>
                  ) : null}
                  {!reviewEligibility || reviewEligibility.bookingId !== booking._id ? (
                    <p className="notice" role="status">Checking review eligibility…</p>
                  ) : reviewEligibility.review ? (
                    <p className="notice" role="status">
                      Thank you for your {reviewEligibility.review.rating}-star review.
                    </p>
                  ) : reviewEligibility.eligible ? (
                    <form onSubmit={(event) => void submitReview(event)}>
                      <label className="booking-field">
                        <span>Rating</span>
                        <select
                          onChange={(event) => setReviewRating(event.target.value)}
                          value={reviewRating}
                        >
                          {[5, 4, 3, 2, 1].map((rating) => (
                            <option key={rating} value={rating}>{rating} stars</option>
                          ))}
                        </select>
                      </label>
                      <label className="booking-field">
                        <span>Your review</span>
                        <textarea
                          maxLength={500}
                          minLength={5}
                          onChange={(event) => setReviewComment(event.target.value)}
                          required
                          rows={4}
                          value={reviewComment}
                        />
                      </label>
                      <button
                        className="button"
                        disabled={isSubmittingReview}
                        type="submit"
                      >
                        {isSubmittingReview ? "Submitting…" : "Submit review"}
                      </button>
                    </form>
                  ) : (
                    <p className="booking-center__hint">
                      Reviews are available after the payment has been validated.
                    </p>
                  )}
                </section>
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
        <ConfirmDialog
          busy={isWorking}
          confirmLabel="Cancel request"
          description={
            <p>
              Cancel the pending booking request for{" "}
              {booking?.event.title ?? "this event"}? This cannot be undone, and
              the assigned manager will no longer review it. You can submit a
              new request later if you still need catering.
            </p>
          }
          destructive
          onClose={() => {
            if (!isWorking) setCancelConfirmOpen(false);
          }}
          onConfirm={() => void performAction("cancel")}
          open={cancelConfirmOpen}
          title="Cancel this booking request?"
        />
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
                  <span>Catering manager</span>
                  <select
                    onChange={(event) => {
                      setPage(1);
                      setManagerFilter(event.target.value);
                    }}
                    value={managerFilter}
                  >
                    <option value="">All managers</option>
                    {managers.map((manager) => (
                      <option key={manager.id} value={manager.id}>
                        {manager.name || manager.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="filter-field">
                  <span>Payment status</span>
                  <select
                    onChange={(event) => {
                      setPage(1);
                      setPaymentStatusFilter(event.target.value);
                    }}
                    value={paymentStatusFilter}
                  >
                    <option value="">All payment statuses</option>
                    {["UNPAID", "PENDING", "PAID", "FAILED", "REFUNDED"].map((paymentStatus) => (
                      <option key={paymentStatus} value={paymentStatus}>
                        {paymentStatus}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="filter-field">
                  <span>Reported issues</span>
                  <select
                    onChange={(event) => {
                      setPage(1);
                      setIssueFilter(event.target.value);
                    }}
                    value={issueFilter}
                  >
                    <option value="">All issue states</option>
                    <option value="OPEN">Issue open</option>
                    <option value="RESOLVED">Issue resolved</option>
                  </select>
                </label>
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
                      {item.issueStatus
                        ? ` · Issue: ${item.issueStatus === "OPEN" ? "Open" : "Resolved"}`
                        : ""}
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
