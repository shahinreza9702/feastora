"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, UtensilsCrossed } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useToast } from "@/components/toast-provider";
import {
  authClient,
  dashboardPathForRole,
  isAppRole,
} from "@/lib/auth-client";
import { imageBackground } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

const navigation = [
  { href: "/", label: "Home" },
  { href: "/packages", label: "Catering Services" },
  { href: "/about", label: "About Us" },
  { href: "/contact", label: "Contact" },
];

export function SiteHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActivePath = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  async function signOut() {
    try {
      const { error } = await authClient.signOut();
      if (error) {
        toast.error(error.message ?? "Sign out failed. Please try again.");
        return;
      }
      setMobileOpen(false);
      toast.success("You have been signed out.");
      router.replace("/");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Sign out failed. Please try again.",
      );
    }
  }

  const accountLinks =
    status === "loading" ? (
      <span className="site-account__checking" role="status">
        Checking account…
      </span>
    ) : status === "error" ? (
      <button className="site-account__login" onClick={retry} type="button">
        Retry account check
      </button>
    ) : status === "authenticated" && session ? (
      <>
        <Link
          className="site-account__dashboard"
          href={dashboardPathForRole(session.user.role)}
          onClick={() => setMobileOpen(false)}
        >
          Dashboard
        </Link>
        <details className="site-account-menu">
          <summary>
            <span className="site-account-menu__avatar">
              {session.user.image && imageBackground(session.user.image) ? (
                <span
                  aria-hidden="true"
                  className="site-account-menu__avatar-image"
                  style={imageBackground(session.user.image)}
                />
              ) : (
                session.user.name.trim().charAt(0).toUpperCase() || "C"
              )}
            </span>
            <span className="site-account-menu__name">{session.user.name}</span>
            <ChevronDown aria-hidden="true" size={14} />
          </summary>
          <div className="site-account-menu__content">
            <Link
              href={dashboardPathForRole(session.user.role)}
              onClick={() => setMobileOpen(false)}
            >
              Dashboard
            </Link>
            <Link
              href={
                isAppRole(session.user.role)
                  ? `/dashboard/${session.user.role.toLowerCase()}/profile`
                  : "/unauthorized"
              }
              onClick={() => setMobileOpen(false)}
            >
              Profile
            </Link>
            <button onClick={() => void signOut()} type="button">
              Logout
            </button>
          </div>
        </details>
      </>
    ) : (
      <>
        <Link className="site-account__login" href="/login">
          Login
        </Link>
        <Link className="button button--small" href="/register">
          Register
        </Link>
      </>
    );

  const closeMobileNavigation = () => setMobileOpen(false);

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="brand" href="/" aria-label="Feastora home">
          <span className="brand__mark">
            <UtensilsCrossed size={19} />
          </span>
          <span>
            Feast<span className="brand__accent">ora</span>
          </span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <Link
              aria-current={isActivePath(item.href) ? "page" : undefined}
              className={isActivePath(item.href) ? "is-active" : undefined}
              href={item.href}
              key={item.href}
            >
              {item.label}
            </Link>
          ))}
          <div className="site-account">{accountLinks}</div>
        </nav>
        <button
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          className="mobile-nav-toggle"
          onClick={() => setMobileOpen((open) => !open)}
          type="button"
        >
          <span aria-hidden="true" />
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </button>
        {mobileOpen ? (
          <nav aria-label="Mobile navigation" className="mobile-nav-panel">
            {navigation.map((item) => (
              <Link
                aria-current={isActivePath(item.href) ? "page" : undefined}
                className={isActivePath(item.href) ? "is-active" : undefined}
                href={item.href}
                key={item.href}
                onClick={closeMobileNavigation}
              >
                {item.label}
              </Link>
            ))}
            <div className="mobile-nav__account">{accountLinks}</div>
          </nav>
        ) : null}
      </div>
    </header>
  );
}
