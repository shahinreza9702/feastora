import { ArrowDown, ArrowRight, BadgeCheck, CalendarDays, ChefHat, CircleDollarSign, ClipboardList, HeartHandshake, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { CategoryShowcase } from "@/components/category-showcase";
import { FeaturedPackages } from "@/components/featured-packages";

const reasons = [
  { icon: BadgeCheck, title: "Curated menus", text: "Browse package menus and included dishes in one place." },
  { icon: CircleDollarSign, title: "Clear pricing", text: "Compare per-person prices before choosing a package." },
  { icon: HeartHandshake, title: "Useful details", text: "Check guest minimums and menu information up front." },
  { icon: ShieldCheck, title: "Easy discovery", text: "Search and filter the catalog to find a suitable menu." },
];

const steps = [
  { icon: Sparkles, title: "Explore menus", text: "Browse catering packages and find a menu that fits your taste." },
  { icon: ClipboardList, title: "Compare details", text: "Review per-person pricing, minimum guests, and included dishes." },
  { icon: CalendarDays, title: "Plan your table", text: "Choose an option that feels right for your gathering." },
];

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div className="hero__image" aria-hidden="true" />
        <div className="hero__shade" aria-hidden="true" />
        <div className="hero__content">
          <span className="hero__label"><span /> GOOD FOOD. GOOD COMPANY.</span>
          <h1>Make room<br />for <em>memories.</em></h1>
          <p>Exceptional catering for the moments that deserve to be shared. Find your menu, gather your people, and enjoy every minute.</p>
          <div className="hero__actions">
            <Link className="button button--light" href="/packages">Explore catering <ArrowRight size={17} /></Link>
            <Link className="hero__secondary" href="#how-it-works">See how it works <ArrowDown size={16} /></Link>
          </div>
        </div>
        <div className="hero__note">
          <ChefHat size={17} />
          <span>Made for moments around the table</span>
        </div>
      </section>

      <FeaturedPackages />
      <CategoryShowcase />

      <section className="section how-section" id="how-it-works">
        <div className="section-heading section-heading--center">
          <span className="eyebrow">A little less planning, a lot more enjoying</span>
          <h2>Gathering well is <em>easy.</em></h2>
          <p>From the first menu to the last plate, CaterPro keeps your event moving.</p>
        </div>
        <div className="steps-grid">
          {steps.map(({ icon: Icon, title, text }, index) => (
            <article className="step-card" key={title}>
              <span className="step-card__number">0{index + 1}</span>
              <span className="step-card__icon"><Icon size={22} strokeWidth={1.7} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="why-section">
        <div className="why-section__inner">
          <div className="why-intro">
            <span className="eyebrow">The CaterPro difference</span>
            <h2>More time for<br />the <em>good stuff.</em></h2>
            <p>Every celebration is different. Finding the right catering should feel simple, clear, and considered.</p>
            <Link className="text-link text-link--light" href="/packages">Find your package <ArrowRight size={17} /></Link>
          </div>
          <div className="reasons-grid">
            {reasons.map(({ icon: Icon, title, text }) => (
              <article className="reason-card" key={title}>
                <Icon size={21} strokeWidth={1.7} />
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="partner-cta" id="partners">
        <span className="eyebrow">For the people behind the menu</span>
        <h2>Let good food find<br />its <em>people.</em></h2>
        <p>We’re building a thoughtful home for catering teams and the communities they serve.</p>
        <Link className="button" href="/packages">Explore CaterPro <ArrowRight size={17} /></Link>
      </section>
    </main>
  );
}
