import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  ChefHat,
  CircleDollarSign,
  ClipboardList,
  HeartHandshake,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import Link from "next/link";
import { CategoryShowcase } from "@/components/category-showcase";
import { FeaturedPackages } from "@/components/featured-packages";
import { Reveal } from "@/components/reveal";
import { ReviewTestimonials } from "@/components/review-testimonials";

const reasons = [
  {
    icon: BadgeCheck,
    title: "Verified Partners",
    text: "Catering teams are reviewed and authorized before their packages appear.",
  },
  {
    icon: UtensilsCrossed,
    title: "Flexible Packages",
    text: "Explore menus for weddings, corporate events, birthdays, and family gatherings.",
  },
  {
    icon: CircleDollarSign,
    title: "Transparent Pricing",
    text: "See the fixed price per guest and guest minimum before you send a request.",
  },
  {
    icon: CalendarCheck,
    title: "Easy Booking Management",
    text: "Track requests, confirmations, event progress, and payments in one dashboard.",
  },
  {
    icon: ShieldCheck,
    title: "Secure Online Payments",
    text: "Pay the full amount once, after completion, through a verified gateway flow.",
  },
];

const steps = [
  {
    icon: Sparkles,
    title: "Explore",
    text: "Browse real catering packages and compare menus, prices, and guest minimums.",
  },
  {
    icon: ClipboardList,
    title: "Submit requirements",
    text: "Share your event date, location, guest count, and special requirements.",
  },
  {
    icon: CalendarCheck,
    title: "Confirm booking",
    text: "Your assigned manager reviews the fixed-price request and confirms the event.",
  },
  {
    icon: HeartHandshake,
    title: "Enjoy the event",
    text: "Follow event progress, then pay securely after the service is completed.",
  },
];

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div className="hero__image" aria-hidden="true" />
        <div className="hero__shade" aria-hidden="true" />
        <div className="hero__content">
          <span className="hero__label">
            <span /> GOOD FOOD. GOOD COMPANY.
          </span>
          <h1>
            Make room
            <br />
            for <em>memories.</em>
          </h1>
          <p>
            Exceptional catering for the moments that deserve to be shared. Find
            your menu, gather your people, and enjoy every minute.
          </p>
          <div className="hero__actions">
            <Link className="button button--light" href="/packages">
              Explore Catering Services <ArrowRight size={17} />
            </Link>
            <Link className="hero__secondary" href="#partners">
              Become a Catering Partner <ArrowDown size={16} />
            </Link>
          </div>
        </div>
        <div className="hero__note">
          <ChefHat size={17} />
          <span>Made for moments around the table</span>
        </div>
      </section>

      <FeaturedPackages />
      <CategoryShowcase />
      <ReviewTestimonials />

      <section className="section how-section" id="how-it-works">
        <div className="section-heading section-heading--center">
          <span className="eyebrow">A little less planning, a lot more enjoying</span>
          <h2>
            Gathering well is <em>easy.</em>
          </h2>
          <p>From the first menu to the last plate, Feastora keeps your event moving.</p>
        </div>
        <Reveal className="steps-grid">
          {steps.map(({ icon: Icon, title, text }, index) => (
            <article className="step-card" key={title}>
              <span className="step-card__number">0{index + 1}</span>
              <span className="step-card__icon">
                <Icon size={22} strokeWidth={1.7} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </Reveal>
      </section>

      <section className="why-section">
        <div className="why-section__inner">
          <div className="why-intro">
            <span className="eyebrow">The Feastora difference</span>
            <h2>
              More time for
              <br />
              the <em>good stuff.</em>
            </h2>
            <p>
              Every celebration is different. Finding the right catering should
              feel simple, clear, and considered.
            </p>
            <Link className="text-link text-link--light" href="/packages">
              Find your package <ArrowRight size={17} />
            </Link>
          </div>
          <Reveal className="reasons-grid" delay={0.08}>
            {reasons.map(({ icon: Icon, title, text }) => (
              <article className="reason-card" key={title}>
                <Icon size={21} strokeWidth={1.7} />
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </Reveal>
        </div>
      </section>

      <section className="partner-cta" id="partners">
        <Reveal>
          <span className="eyebrow">For the people behind the menu</span>
          <h2>
            Let good food find
            <br />
            its <em>people.</em>
          </h2>
          <p>
            Join Feastora as a catering partner, publish your menus, and manage
            booking requests, event progress, and payments from one workspace.
          </p>
          <Link className="button" href="/contact?subject=PARTNER">
            Become a Catering Partner <ArrowRight size={17} />
          </Link>
        </Reveal>
      </section>
    </main>
  );
}
