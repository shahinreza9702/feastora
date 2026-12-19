"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, UtensilsCrossed } from "lucide-react";
import { useRouter } from "next/navigation";
import { authClient, dashboardPathForRole } from "@/lib/auth-client";
import { imageBackground } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

export function SiteHeader() {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  async function signOut() {
    setSignOutError("");
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setSignOutError(error.message ?? "Sign out failed");
        return;
      }
      router.replace("/");
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : "Sign out failed",
      );
    }
  }

  const accountLinks =
    status === "loading" ? (
      <span className="site-account__checking" role="status">Checking account…</span>
    ) : status === "error" ? (
      <button className="site-account__login" onClick={retry} type="button">
        Retry account check
      </button>
    ) : status === "authenticated" && session ? (
      session.user.role === "CUSTOMER" ? (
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
            <span>{session.user.name}</span>
            <ChevronDown aria-hidden="true" size={14} />
          </summary>
          <div className="site-account-menu__content">
            <Link href="/dashboard/customer" onClick={() => setMobileOpen(false)}>My dashboard</Link>
            <Link href="/dashboard/customer/bookings" onClick={() => setMobileOpen(false)}>My bookings</Link>
            <Link href="/dashboard/customer/payments" onClick={() => setMobileOpen(false)}>Payments</Link>
            <Link href="/dashboard/customer/profile" onClick={() => setMobileOpen(false)}>Profile</Link>
            <button onClick={() => { setMobileOpen(false); void signOut(); }} type="button">Sign out</button>
          </div>
        </details>
      ) : (
        <>
          <Link
            className="site-account__dashboard"
            href={dashboardPathForRole(session.user.role)}
            onClick={() => setMobileOpen(false)}
          >
            {session.user.role === "ADMIN" ? "Admin panel" : "Manager panel"}
          </Link>
          <button className="site-account__signout" onClick={() => { setMobileOpen(false); void signOut(); }} type="button">
            Sign out
          </button>
        </>
      )
    ) : (
      <>
        <Link className="site-account__login" href="/login">Sign in</Link>
        <Link className="button button--small" href="/register">Create account</Link>
      </>
    );

  const closeMobileNavigation = () => setMobileOpen(false);

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="brand" href="/" aria-label="CaterPro home">
          <span className="brand__mark"><UtensilsCrossed size={19} /></span>
          <span>Cater<span className="brand__accent">Pro</span></span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          <Link href="/">Home</Link>
          <Link href="/packages">Packages</Link>
          <Link href="/about">About</Link>
          <Link href="/contact">Contact</Link>
          <div className="site-account">{accountLinks}</div>
        </nav>
        <button
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          className="mobile-nav-toggle"
          onClick={() => setMobileOpen((open) => !open)}
          type="button"
        >
          <span /><span /><span />
        </button>
        {mobileOpen ? (
          <nav aria-label="Mobile navigation" className="mobile-nav-panel">
            <Link href="/" onClick={closeMobileNavigation}>Home</Link>
            <Link href="/packages" onClick={closeMobileNavigation}>Packages</Link>
            <Link href="/about" onClick={closeMobileNavigation}>About</Link>
            <Link href="/contact" onClick={closeMobileNavigation}>Contact</Link>
            <div className="mobile-nav__account">{accountLinks}</div>
          </nav>
        ) : null}
      </div>
      {signOutError ? (
        <p className="site-header__error" role="alert">{signOutError}</p>
      ) : null}
    </header>
  );
}
