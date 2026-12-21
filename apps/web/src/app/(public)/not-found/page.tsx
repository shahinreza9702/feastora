import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, UtensilsCrossed } from "lucide-react";

export const metadata: Metadata = {
  title: "Page not found | Feastora",
  robots: { index: false, follow: false },
};

export default function NotFoundPage() {
  return (
    <main className="not-found">
      <UtensilsCrossed aria-hidden="true" size={34} />
      <span className="eyebrow">404 · Nothing on the table</span>
      <h1>We can’t find that page.</h1>
      <p>
        The link may be old, or the page may have moved. Let’s find another way
        back to the table.
      </p>
      <div className="error-actions">
        <Link className="button" href="/">
          <ArrowLeft aria-hidden="true" size={16} /> Return to Homepage
        </Link>
        <Link className="button button--quiet" href="/packages">
          Explore packages
        </Link>
      </div>
    </main>
  );
}
