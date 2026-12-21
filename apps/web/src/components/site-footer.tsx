import Link from "next/link";
import {
  Mail,
  MapPin,
  Phone,
  UtensilsCrossed,
} from "lucide-react";
import { NewsletterForm } from "@/components/newsletter-form";

function XLogo({ size = 16 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117l11.966 15.644Z" />
    </svg>
  );
}

function InstagramLogo({ size = 15 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={size}
    >
      <rect height="19" rx="5" width="19" x="2.5" y="2.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" fill="currentColor" r="1.1" stroke="none" />
    </svg>
  );
}

function FacebookLogo({ size = 15 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M13.5 21v-7h2.4l.36-2.8H13.5V9.4c0-.81.23-1.36 1.39-1.36h1.48V5.53a19.8 19.8 0 0 0-2.16-.11c-2.14 0-3.6 1.3-3.6 3.7v2.08H8.2V14h2.41v7h2.89Z" />
    </svg>
  );
}

function LinkedinLogo({ size = 15 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M6.94 8.5H4.1V19.5h2.84V8.5ZM5.52 4.5a1.64 1.64 0 1 0 0 3.28 1.64 1.64 0 0 0 0-3.28ZM19.9 13.33c0-3.08-1.64-4.51-3.83-4.51a3.3 3.3 0 0 0-2.98 1.64h-.06V8.5h-2.72V19.5h2.84v-5.45c0-1.44.27-2.83 2.06-2.83 1.75 0 1.77 1.64 1.77 2.92v5.36h2.84l.08-6.17Z" />
    </svg>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div>
          <Link className="brand brand--footer" href="/">
            <span className="brand__mark">
              <UtensilsCrossed size={18} />
            </span>
            <span>
              Cater<span className="brand__accent">Pro</span>
            </span>
          </Link>
          <p>
            Thoughtful catering for the moments that bring people together. Find
            a menu, plan the details, and enjoy the table.
          </p>
          <NewsletterForm />
        </div>
        <div className="footer-links">
          <span className="eyebrow">Explore</span>
          <Link href="/">Home</Link>
          <Link href="/packages">Catering Services</Link>
          <Link href="/about">About Us</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/#how-it-works">How it works</Link>
          <Link href="/#partners">Become a Catering Partner</Link>
        </div>
        <div className="site-footer__contact">
          <span className="eyebrow">Get in touch</span>
          <a href="mailto:hello@caterpro.com">
            <Mail aria-hidden="true" size={14} /> hello@caterpro.com
          </a>
          <a href="tel:+88025550142">
            <Phone aria-hidden="true" size={14} /> +880 2 555 0142
          </a>
          <span>
            <MapPin aria-hidden="true" size={14} /> Dhaka, Bangladesh
          </span>
          <span className="site-footer__social" aria-label="CaterPro social media">
            <a
              aria-label="CaterPro on X"
              href="https://x.com/caterpro"
              rel="noopener noreferrer"
              target="_blank"
            >
              <XLogo />
            </a>
            <a
              aria-label="CaterPro on Instagram"
              href="https://instagram.com/caterpro"
              rel="noopener noreferrer"
              target="_blank"
            >
              <InstagramLogo />
            </a>
            <a
              aria-label="CaterPro on Facebook"
              href="https://facebook.com/caterpro"
              rel="noopener noreferrer"
              target="_blank"
            >
              <FacebookLogo />
            </a>
            <a
              aria-label="CaterPro on LinkedIn"
              href="https://linkedin.com/company/caterpro"
              rel="noopener noreferrer"
              target="_blank"
            >
              <LinkedinLogo />
            </a>
          </span>
        </div>
        <p className="copyright">
          © {new Date().getFullYear()} CaterPro. All rights reserved. Made for
          memorable gatherings.
        </p>
      </div>
    </footer>
  );
}
