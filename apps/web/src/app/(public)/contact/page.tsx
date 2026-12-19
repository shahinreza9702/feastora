import { ArrowRight, CalendarDays, CircleHelp, Package } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contact CaterPro",
  description: "Find the right path for catering packages and booking updates.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <main className="public-info-page">
      <section className="page-intro">
        <div className="page-intro__inner">
          <span className="eyebrow">Contact and support</span>
          <h1>Let’s plan your<br /><em>next gathering.</em></h1>
          <p>
            Choose the path that fits your question. CaterPro keeps package
            details and booking updates available in one place.
          </p>
        </div>
      </section>
      <section className="public-info-section">
        <div className="public-contact-cards">
          <article>
            <Package aria-hidden="true" size={22} />
            <h2>Choosing a menu</h2>
            <p>Compare available packages, menus, guest minimums, and prices.</p>
            <Link href="/packages">Browse packages <ArrowRight size={15} /></Link>
          </article>
          <article>
            <CalendarDays aria-hidden="true" size={22} />
            <h2>About a booking</h2>
            <p>Sign in to review your request, event details, and latest status.</p>
            <Link href="/login">Sign in to your account <ArrowRight size={15} /></Link>
          </article>
          <article>
            <CircleHelp aria-hidden="true" size={22} />
            <h2>Planning an event</h2>
            <p>Open a package and send a request with your event information.</p>
            <Link href="/packages">Start a booking request <ArrowRight size={15} /></Link>
          </article>
        </div>
        <p className="public-contact-note">
          CaterPro does not currently offer a separate email or live-chat
          support channel. Booking-specific updates are shown in your account.
        </p>
      </section>
    </main>
  );
}
