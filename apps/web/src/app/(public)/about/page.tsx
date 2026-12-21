import { HeartHandshake, ShieldCheck, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { Reveal } from "@/components/reveal";

export const metadata: Metadata = {
  title: "About CaterPro",
  description: "Learn how CaterPro makes catering menus and event planning clearer.",
  alternates: { canonical: "/about" },
};

const principles = [
  {
    icon: UtensilsCrossed,
    title: "Menus made clear",
    description:
      "See package ingredients, guest minimums, and per-person pricing before making a booking request.",
  },
  {
    icon: HeartHandshake,
    title: "People first",
    description:
      "CaterPro connects customers with the catering teams responsible for their selected packages.",
  },
  {
    icon: ShieldCheck,
    title: "Reliable details",
    description:
      "Booking totals and payment status are confirmed by the service, not by information submitted in a browser.",
  },
];

export default function AboutPage() {
  return (
    <main className="public-info-page">
      <section className="page-intro">
        <div className="page-intro__inner">
          <span className="eyebrow">About CaterPro</span>
          <h1>Good food brings<br /><em>people together.</em></h1>
          <p>
            CaterPro makes it easier to discover catering menus, compare
            practical details, and organize the food around your gathering.
          </p>
        </div>
      </section>
      <section className="public-info-section">
        <Reveal className="public-info-section__heading">
          <span className="eyebrow">A simpler way to plan</span>
          <h2>More clarity for every occasion.</h2>
          <p>
            Explore packages at your pace, send a request when you are ready,
            and keep booking updates together in your account.
          </p>
        </Reveal>
        <div className="public-principles">
          {principles.map(({ icon: Icon, title, description }, index) => (
            <Reveal delay={index * 0.08} key={title}>
              <article>
                <Icon aria-hidden="true" size={22} />
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            </Reveal>
          ))}
        </div>
        <Link className="button" href="/packages">Explore catering packages</Link>
      </section>
    </main>
  );
}
