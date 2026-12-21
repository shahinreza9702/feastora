"use client";

import { ArrowLeft, CalendarDays, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { dashboardPathForRole } from "@/lib/auth-client";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { useToast } from "@/components/toast-provider";
import {
  authenticatedApiJson,
  type Booking,
  type BookingEventType,
  eventTypeLabels,
} from "@/lib/bookings";
import { formatPrice, type CateringPackage } from "@/lib/packages";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";

const eventTypes = Object.keys(eventTypeLabels) as BookingEventType[];

export function BookingRequestForm({
  packageInfo,
}: {
  packageInfo: CateringPackage;
}) {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState<BookingEventType>("OTHER");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [location, setLocation] = useState("");
  const [guestCount, setGuestCount] = useState(packageInfo.minimumGuests);
  const [contactPhone, setContactPhone] = useState("");
  const [requirements, setRequirements] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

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
      router.replace(dashboardPathForRole(session.user.role));
    }
  }, [router, session, status]);

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      const start = new Date(startsAt);
      const end = new Date(endsAt);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        throw new Error("Enter a valid event start and end time.");
      }
      if (start <= new Date()) {
        throw new Error("The event start must be in the future.");
      }
      if (end <= start) {
        throw new Error("The event end must be after its start.");
      }

      const booking = await authenticatedApiJson<Booking>("/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: packageInfo._id,
          contactPhone,
          event: {
            title: eventTitle,
            type: eventType,
            startsAt: start.toISOString(),
            endsAt: end.toISOString(),
            location,
            guestCount,
            requirements,
          },
        }),
      });
      toast.success("Booking request submitted. Your manager will review it.");
      router.push(`/dashboard/customer/bookings/${booking._id}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The booking request failed.";
      setErrorMessage(message);
      toast.error(message);
      setIsSubmitting(false);
    }
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session || session.user.role !== "CUSTOMER") {
    return <AuthSessionLoading message="Checking your access…" />;
  }

  const totalEstimate = packageInfo.pricePerPerson * guestCount;

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <Link className="back-link" href={`/packages/${encodeURIComponent(packageInfo.slug)}`}>
          <ArrowLeft aria-hidden="true" size={17} /> Back to package
        </Link>
        <div className="booking-form-layout">
          <section className="booking-form-panel">
            <span className="eyebrow">New booking request</span>
            <h1>Tell us about your event.</h1>
            <p className="booking-form-intro">
              Your request is sent to the manager assigned to this package.
              Pricing is confirmed by the server from the current package rate.
            </p>

            <form className="booking-form" onSubmit={(event) => void submitBooking(event)}>
              <label className="booking-field">
                <span>Event title</span>
                <input
                  autoComplete="off"
                  maxLength={120}
                  minLength={3}
                  onChange={(event) => setEventTitle(event.target.value)}
                  required
                  value={eventTitle}
                />
              </label>

              <div className="booking-form__row">
                <label className="booking-field">
                  <span>Event type</span>
                  <select
                    onChange={(event) =>
                      setEventType(event.target.value as BookingEventType)
                    }
                    value={eventType}
                  >
                    {eventTypes.map((type) => (
                      <option key={type} value={type}>
                        {eventTypeLabels[type]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="booking-field">
                  <span>Guest count</span>
                  <input
                    max={5000}
                    min={packageInfo.minimumGuests}
                    onChange={(event) => setGuestCount(Number(event.target.value))}
                    required
                    type="number"
                    value={guestCount}
                  />
                </label>
              </div>

              <div className="booking-form__row">
                <label className="booking-field">
                  <span>Event starts</span>
                  <input
                    onChange={(event) => setStartsAt(event.target.value)}
                    required
                    type="datetime-local"
                    value={startsAt}
                  />
                </label>
                <label className="booking-field">
                  <span>Event ends</span>
                  <input
                    onChange={(event) => setEndsAt(event.target.value)}
                    required
                    type="datetime-local"
                    value={endsAt}
                  />
                </label>
              </div>

              <label className="booking-field">
                <span>Event location</span>
                <input
                  autoComplete="street-address"
                  maxLength={1000}
                  minLength={5}
                  onChange={(event) => setLocation(event.target.value)}
                  required
                  value={location}
                />
              </label>

              <label className="booking-field">
                <span>Contact phone</span>
                <input
                  autoComplete="tel"
                  maxLength={25}
                  minLength={7}
                  onChange={(event) => setContactPhone(event.target.value)}
                  pattern="[+0-9().\s-]+"
                  required
                  type="tel"
                  value={contactPhone}
                />
              </label>

              <label className="booking-field">
                <span>Additional requirements <small>Optional</small></span>
                <textarea
                  maxLength={2000}
                  onChange={(event) => setRequirements(event.target.value)}
                  rows={4}
                  value={requirements}
                />
              </label>

              <div className="booking-contact">
                <span>Requesting as</span>
                <strong>{session.user.name}</strong>
                <span>{session.user.email}</span>
              </div>

              {errorMessage ? (
                <p className="notice notice--error" role="alert">
                  {errorMessage}
                </p>
              ) : null}

              <button
                className="button booking-submit"
                disabled={isSubmitting || guestCount < packageInfo.minimumGuests}
                type="submit"
              >
                {isSubmitting ? (
                  <LoaderCircle aria-hidden="true" className="auth-spinner" size={17} />
                ) : (
                  <CalendarDays aria-hidden="true" size={17} />
                )}
                {isSubmitting ? "Sending request…" : "Send booking request"}
              </button>
            </form>
          </section>

          <aside className="booking-summary">
            <span className="eyebrow">Selected package</span>
            <h2>{packageInfo.name}</h2>
            <p>{packageInfo.categoryId?.name ?? "Catering package"}</p>
            <div className="booking-summary__line">
              <span>Rate per guest</span>
              <strong>{formatPrice(packageInfo.pricePerPerson)}</strong>
            </div>
            <div className="booking-summary__line">
              <span>Guests</span>
              <strong>{guestCount}</strong>
            </div>
            <div className="booking-summary__total">
              <span>Estimated total</span>
              <strong>{formatPrice(totalEstimate)}</strong>
            </div>
            <p className="booking-summary__note">
              Estimate only. The API recalculates the total using the live
              package price. Payment is not collected at this stage.
            </p>
            <p className="booking-summary__minimum">
              Minimum {packageInfo.minimumGuests} guests
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
