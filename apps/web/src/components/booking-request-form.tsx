"use client";

import { ArrowLeft, CalendarDays, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { authClient, dashboardPathForRole } from "@/lib/auth-client";
import {
  authenticatedApiJson,
  type Booking,
  type BookingEventType,
  eventTypeLabels,
} from "@/lib/bookings";
import { formatPrice, type CateringPackage } from "@/lib/packages";

const eventTypes = Object.keys(eventTypeLabels) as BookingEventType[];

export function BookingRequestForm({
  packageInfo,
}: {
  packageInfo: CateringPackage;
}) {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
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
    if (isPending) return;
    if (!session) {
      router.replace("/login");
      return;
    }
    if (session.user.role !== "CUSTOMER") {
      router.replace(dashboardPathForRole(session.user.role));
    }
  }, [isPending, router, session]);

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
      router.push(`/dashboard/customer/bookings/${booking._id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "The booking request failed.",
      );
      setIsSubmitting(false);
    }
  }

  if (
    isPending ||
    !session ||
    session.user.role !== "CUSTOMER"
  ) {
    return (
      <main className="auth-page">
        <div className="auth-loading" role="status">
          <LoaderCircle aria-hidden="true" className="auth-spinner" size={20} />
          Checking your access…
        </div>
      </main>
    );
  }

  const totalEstimate = packageInfo.pricePerPerson * guestCount;

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <Link className="back-link" href={`/packages/${packageInfo._id}`}>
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
