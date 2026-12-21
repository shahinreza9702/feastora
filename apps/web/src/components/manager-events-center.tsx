"use client";

import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock3,
  MapPin,
  RefreshCw,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast-provider";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import {
  authenticatedApiJson,
  bookingStatusLabels,
  formatBookingDate,
  progressStatusLabels,
  type Booking,
  type BookingList,
  type EventProgressStatus,
} from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

type EventTab = "upcoming" | "ongoing" | "completed";

const eventTabs: Array<{ value: EventTab; label: string; helper: string }> = [
  {
    value: "upcoming",
    label: "Upcoming",
    helper: "Confirmed events that have not started preparation yet.",
  },
  {
    value: "ongoing",
    label: "Ongoing",
    helper: "Events in preparation or currently in progress.",
  },
  {
    value: "completed",
    label: "Completed",
    helper: "Events marked as completed by the catering manager.",
  },
];

const nextProgress: Partial<Record<EventProgressStatus, EventProgressStatus>> = {
  NOT_STARTED: "PREPARATION",
  PREPARATION: "IN_PROGRESS",
  IN_PROGRESS: "COMPLETED",
};

const progressActionLabels: Partial<Record<EventProgressStatus, string>> = {
  PREPARATION: "Start preparation",
  IN_PROGRESS: "Mark in progress",
  COMPLETED: "Mark completed",
};

const progressSteps: EventProgressStatus[] = [
  "NOT_STARTED",
  "PREPARATION",
  "IN_PROGRESS",
  "COMPLETED",
];

const eventStepLabels: Record<EventProgressStatus, string> = {
  NOT_STARTED: "Confirmed",
  PREPARATION: "Preparation",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

function eventTabFor(booking: Booking): EventTab {
  if (booking.status === "COMPLETED" || booking.progressStatus === "COMPLETED") {
    return "completed";
  }
  if (
    booking.progressStatus === "PREPARATION" ||
    booking.progressStatus === "IN_PROGRESS"
  ) {
    return "ongoing";
  }
  return "upcoming";
}

export function ManagerEventsCenter() {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [completionTarget, setCompletionTarget] = useState<Booking | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [totals, setTotals] = useState({ confirmed: 0, completed: 0 });
  const [activeTab, setActiveTab] = useState<EventTab>("upcoming");
  const [updatingId, setUpdatingId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const loadKey = JSON.stringify({ refreshKey, userId: session?.user.id });
  const isLoading =
    status === "authenticated" &&
    session?.user.role === "MANAGER" &&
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
    if (session && session.user.role !== "MANAGER") {
      router.replace("/unauthorized");
    }
  }, [router, session, status]);

  useEffect(() => {
    if (status !== "authenticated" || session?.user.role !== "MANAGER") return;
    const controller = new AbortController();
    let active = true;

    async function loadEvents() {
      try {
        const [confirmed, completed] = await Promise.all([
          authenticatedApiJson<BookingList>(
            "/manager/bookings?status=CONFIRMED&page=1&pageSize=50&sort=eventAsc",
            { signal: controller.signal },
          ),
          authenticatedApiJson<BookingList>(
            "/manager/bookings?status=COMPLETED&page=1&pageSize=50&sort=eventAsc",
            { signal: controller.signal },
          ),
        ]);
        if (!active) return;
        setBookings([...confirmed.items, ...completed.items]);
        setTotals({
          confirmed: confirmed.pagination.total,
          completed: completed.pagination.total,
        });
        setErrorMessage("");
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Events could not be loaded.",
          );
        }
      } finally {
        if (active) setLoadedKey(loadKey);
      }
    }

    void loadEvents();
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadKey, refreshKey, session, status]);

  const grouped = useMemo(() => {
    const groups: Record<EventTab, Booking[]> = {
      upcoming: [],
      ongoing: [],
      completed: [],
    };
    for (const booking of bookings) {
      groups[eventTabFor(booking)].push(booking);
    }
    return groups;
  }, [bookings]);

  async function performProgress(
    booking: Booking,
    next: EventProgressStatus,
  ) {
    setUpdatingId(booking._id);
    setErrorMessage("");
    setNotice("");
    try {
      const updated = await authenticatedApiJson<Booking>(
        `/manager/bookings/${encodeURIComponent(booking._id)}/progress`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ progressStatus: next }),
        },
      );
      setBookings((items) =>
        items.map((item) => (item._id === updated._id ? updated : item)),
      );
      const successMessage = `${updated.bookingReference} is now ${progressStatusLabels[updated.progressStatus].toLowerCase()}.`;
      setNotice(successMessage);
      toast.success(successMessage);
      setCompletionTarget(null);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Event progress could not be updated.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setUpdatingId("");
    }
  }

  function advanceProgress(booking: Booking) {
    const next = nextProgress[booking.progressStatus];
    if (!next) return;
    if (next === "COMPLETED") {
      setCompletionTarget(booking);
      return;
    }
    void performProgress(booking, next);
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || session?.user.role !== "MANAGER") {
    return <AuthSessionLoading message="Checking manager access..." />;
  }

  const activeBookings = grouped[activeTab];
  const activeTabMeta = eventTabs.find((tab) => tab.value === activeTab);
  const loadedConfirmed = bookings.filter(
    (booking) => booking.status === "CONFIRMED",
  ).length;
  const loadedCompleted = bookings.length - loadedConfirmed;

  return (
    <main className="booking-page manager-events-page">
      <div className="booking-page__inner">
        <div className="booking-center__heading">
          <div>
            <span className="eyebrow">Manager workspace</span>
            <h1>Event progress</h1>
            <p>
              Track confirmed events from preparation through completion and
              update progress one approved step at a time.
            </p>
          </div>
          <button
            className="button button--quiet button--small"
            disabled={isLoading}
            onClick={() => setRefreshKey((key) => key + 1)}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Refresh
          </button>
        </div>

        <div className="manager-events-tabs" role="tablist" aria-label="Event stages">
          {eventTabs.map((tab) => (
            <button
              aria-selected={activeTab === tab.value}
              className={activeTab === tab.value ? "is-active" : ""}
              key={tab.value}
              onClick={() => setActiveTab(tab.value)}
              role="tab"
              type="button"
            >
              <span>{tab.label}</span>
              <strong>{grouped[tab.value].length}</strong>
            </button>
          ))}
        </div>

        {errorMessage ? (
          <div className="notice notice--error booking-center__notice" role="alert">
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
        {notice ? (
          <p className="notice management-success booking-center__notice" role="status">
            {notice}
          </p>
        ) : null}
        <p className="manager-events-note">
          Payment status is confirmed only by the payment gateway after the
          customer completes checkout. Managers cannot mark a booking as paid.
        </p>

        {isLoading ? (
          <p className="notice booking-center__notice" role="status">
            Loading confirmed events...
          </p>
        ) : activeBookings.length === 0 ? (
          <p className="notice booking-center__notice">
            {activeTabMeta?.helper} No events are in this stage right now.
          </p>
        ) : (
          <div className="manager-events-grid">
            {activeBookings.map((booking) => {
              const next = nextProgress[booking.progressStatus];
              const currentStepIndex = progressSteps.indexOf(booking.progressStatus);
              return (
                <article className="manager-events-card" key={booking._id}>
                  <header className="manager-events-card__header">
                    <div>
                      <span className="eyebrow">{booking.bookingReference}</span>
                      <h2>{booking.event.title}</h2>
                      <p>{booking.packageSnapshot.name}</p>
                    </div>
                    <span
                      className={`booking-status booking-status--${booking.status.toLowerCase()}`}
                    >
                      {bookingStatusLabels[booking.status]}
                    </span>
                  </header>

                  <dl className="manager-events-card__facts">
                    <div>
                      <dt>
                        <Users aria-hidden="true" size={14} /> Customer
                      </dt>
                      <dd>
                        {booking.customerContact.name}
                        <small>{booking.customerContact.email}</small>
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <MapPin aria-hidden="true" size={14} /> Location
                      </dt>
                      <dd>{booking.event.location}</dd>
                    </div>
                    <div>
                      <dt>
                        <CalendarClock aria-hidden="true" size={14} /> Event date
                      </dt>
                      <dd>{formatBookingDate(booking.event.startsAt)}</dd>
                    </div>
                    <div>
                      <dt>Guests</dt>
                      <dd>{booking.event.guestCount.toLocaleString("en-US")}</dd>
                    </div>
                    <div>
                      <dt>Package</dt>
                      <dd>{booking.packageSnapshot.name}</dd>
                    </div>
                    <div>
                      <dt>Total</dt>
                      <dd>{formatPrice(booking.totalAmount)}</dd>
                    </div>
                  </dl>

                  <div className="manager-events-card__progress">
                    <ol aria-label="Event progress steps">
                      {progressSteps.map((step, index) => (
                        <li
                          className={
                            index < currentStepIndex
                              ? "is-complete"
                              : index === currentStepIndex
                                ? "is-current"
                                : ""
                          }
                          key={step}
                        >
                          <span aria-hidden="true">
                            {index < currentStepIndex ? (
                              <CheckCircle2 size={14} />
                            ) : (
                              <Clock3 size={14} />
                            )}
                          </span>
                          {eventStepLabels[step]}
                        </li>
                      ))}
                    </ol>
                    <p>
                      Payment status:{" "}
                      <strong>{booking.payment.status}</strong> (read-only)
                    </p>
                  </div>

                  <footer className="manager-events-card__actions">
                    <Link
                      className="button button--quiet button--small"
                      href={`/dashboard/manager/bookings/${encodeURIComponent(booking._id)}`}
                    >
                      View booking <ArrowRight aria-hidden="true" size={15} />
                    </Link>
                    {next ? (
                      <button
                        className="button button--small"
                        disabled={updatingId === booking._id}
                        onClick={() => advanceProgress(booking)}
                        type="button"
                      >
                        {updatingId === booking._id
                          ? "Updating..."
                          : progressActionLabels[next]}
                      </button>
                    ) : (
                      <span className="manager-events-card__done">
                        Event completed
                      </span>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )}

        {totals.confirmed > loadedConfirmed || totals.completed > loadedCompleted ? (
          <p className="admin-overview-footnote">
            Showing the first {loadedConfirmed} of {totals.confirmed} confirmed
            events and the first {loadedCompleted} of {totals.completed}{" "}
            completed events. Open bookings for the complete paginated list.
          </p>
        ) : null}
      </div>
      <ConfirmDialog
        busy={
          Boolean(completionTarget) &&
          updatingId === completionTarget?._id
        }
        confirmLabel="Mark event completed"
        description={
          <p>
            Mark the event for booking {completionTarget?.bookingReference} as
            completed? The customer will then be able to pay the full amount
            online. Payment status stays controlled by the payment gateway.
          </p>
        }
        onClose={() => {
          if (!updatingId) setCompletionTarget(null);
        }}
        onConfirm={() => {
          if (completionTarget) {
            void performProgress(completionTarget, "COMPLETED");
          }
        }}
        open={Boolean(completionTarget)}
        title="Complete this event?"
      />
    </main>
  );
}
