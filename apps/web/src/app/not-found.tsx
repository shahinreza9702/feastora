import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found | Feastora",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="public-site public-site--standalone">
      <main className="not-found">
        <span className="eyebrow">Nothing on the table</span>
        <h1>We can’t find that page.</h1>
        <p>The link may be old, or the page may have moved. Let’s find another way.</p>
        <Link className="button" href="/">Return to Homepage</Link>
      </main>
    </div>
  );
}
