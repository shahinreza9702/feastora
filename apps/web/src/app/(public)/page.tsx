import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  Check,
  ChefHat,
  CircleDollarSign,
  ClipboardList,
  HeartHandshake,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { CategoryShowcase } from "@/components/category-showcase";
import { FeaturedPackages } from "@/components/featured-packages";
import { HeroSlider } from "@/components/hero-slider";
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

const tableNotes = [
  "Verified catering partners and real menus",
  "Upfront per-guest pricing and guest minimums",
  "One dashboard for booking updates and payments",
];

export default function Home() {
  return (
    <main>
      <HeroSlider />

      <FeaturedPackages />

      <section className="about-section" id="about">
        <div className="about-section__inner">
          <Reveal className="about-section__media">
            <div className="about-section__image">
              <Image
                alt="A catered spread of freshly prepared dishes arranged for a gathering"
                className="about-section__img"
                fill
                sizes="(max-width: 900px) 100vw, 46vw"
                src="/images/about-catering.jpg"
              />
            </div>
            <div aria-hidden="true" className="about-section__caption">
              <ChefHat size={18} strokeWidth={1.6} />
              <span>Prepared for the moments that matter</span>
            </div>
          </Reveal>
          <Reveal className="about-section__copy" delay={0.08}>
            <span className="eyebrow">The Feastora table</span>
            <h2>
              Good food, gathered with <em>care.</em>
            </h2>
            <p className="about-section__lead">
              Feastora connects you with catering teams who care about the
              details, so hosting feels less like planning and more like
              gathering. Every package puts the menu, guest minimum, and
              per-person price in plain view before you send a request.
            </p>
            <ul className="about-section__list">
              {tableNotes.map((note) => (
                <li key={note}>
                  <span className="about-section__check" aria-hidden="true">
                    <Check size={14} strokeWidth={2.2} />
                  </span>
                  {note}
                </li>
              ))}
            </ul>
            <Link className="text-link" href="/about">
              More about Feastora <ArrowRight aria-hidden="true" size={17} />
            </Link>
          </Reveal>
        </div>
      </section>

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
                <Icon aria-hidden="true" size={22} strokeWidth={1.7} />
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
              Find your package <ArrowRight aria-hidden="true" size={17} />
            </Link>
          </div>
          <Reveal className="reasons-grid" delay={0.08}>
            {reasons.map(({ icon: Icon, title, text }) => (
              <article className="reason-card" key={title}>
                <Icon aria-hidden="true" size={21} strokeWidth={1.7} />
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
            Become a Catering Partner <ArrowRight aria-hidden="true" size={17} />
          </Link>
        </Reveal>
      </section>
    </main>
  );
}
