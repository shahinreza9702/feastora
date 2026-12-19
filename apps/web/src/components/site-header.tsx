import Link from "next/link";
import { UtensilsCrossed } from "lucide-react";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="brand" href="/" aria-label="CaterPro home">
          <span className="brand__mark"><UtensilsCrossed size={19} /></span>
          <span>Cater<span className="brand__accent">Pro</span></span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          <Link href="/">Home</Link>
          <Link href="/#packages">Catering services</Link>
          <Link href="/#how-it-works">How it works</Link>
          <Link className="button button--small" href="/packages">Explore packages</Link>
        </nav>
        <details className="mobile-nav">
          <summary aria-label="Open navigation menu"><span /><span /><span /></summary>
          <nav aria-label="Mobile navigation">
            <Link href="/">Home</Link>
            <Link href="/#packages">Catering services</Link>
            <Link href="/#how-it-works">How it works</Link>
            <Link href="/packages">Explore packages</Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
