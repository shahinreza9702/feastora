import Link from "next/link";
import { UtensilsCrossed } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div>
          <Link className="brand brand--footer" href="/">
            <span className="brand__mark"><UtensilsCrossed size={18} /></span>
            <span>Cater<span className="brand__accent">Pro</span></span>
          </Link>
          <p>Thoughtful catering for the moments that bring people together.</p>
        </div>
        <div className="footer-links">
          <span className="eyebrow">Explore</span>
          <Link href="/packages">Catering packages</Link>
          <Link href="/about">About CaterPro</Link>
          <Link href="/contact">Contact and support</Link>
          <Link href="/#how-it-works">How it works</Link>
        </div>
        <p className="copyright">© {new Date().getFullYear()} CaterPro. Made for memorable gatherings.</p>
      </div>
    </footer>
  );
}
