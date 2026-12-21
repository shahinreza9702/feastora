import { Mail, MapPin, Phone } from "lucide-react";
import type { Metadata } from "next";
import { ContactForm } from "@/components/contact-form";

export const metadata: Metadata = {
  title: "Contact Feastora",
  description:
    "Contact the Feastora team about catering packages, bookings, or becoming a catering partner.",
  alternates: { canonical: "/contact" },
};

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string | string[] }>;
}) {
  const { subject } = await searchParams;
  const initialSubject = Array.isArray(subject) ? subject[0] : subject;

  return (
    <main className="public-info-page">
      <section className="page-intro">
        <div className="page-intro__inner">
          <span className="eyebrow">Contact and support</span>
          <h1>
            Let’s plan your
            <br />
            <em>next gathering.</em>
          </h1>
          <p>
            Questions about a menu, a booking, or joining Feastora as a catering
            partner? Send us a message and our team will follow up.
          </p>
        </div>
      </section>
      <section className="public-info-section">
        <div className="contact-layout">
          <aside className="contact-details">
            <span className="eyebrow">Reach us directly</span>
            <h2>We’re here to help.</h2>
            <p>
              Booking-specific updates, event progress, and payment history are
              always available in your Feastora dashboard.
            </p>
            <ul className="contact-details__list">
              <li>
                <Mail aria-hidden="true" size={18} />
                <span>
                  <strong>Email</strong>
                  <a href="mailto:hello@feastora.com">hello@feastora.com</a>
                </span>
              </li>
              <li>
                <Phone aria-hidden="true" size={18} />
                <span>
                  <strong>Phone</strong>
                  <a href="tel:+88025550142">+880 2 555 0142</a>
                </span>
              </li>
              <li>
                <MapPin aria-hidden="true" size={18} />
                <span>
                  <strong>Service base</strong>
                  Dhaka, Bangladesh
                </span>
              </li>
            </ul>
          </aside>
          <ContactForm initialSubject={initialSubject} />
        </div>
      </section>
    </main>
  );
}
