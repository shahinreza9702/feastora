"use client";

import { useState } from "react";
import Link from "next/link";
import { UtensilsCrossed } from "lucide-react";
import { useRouter } from "next/navigation";
import { authClient, dashboardPathForRole } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/use-auth-session";

export function SiteHeader() {
  const router = useRouter();
  const { session, status } = useAuthSession();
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

  const accountLinks = status === "loading" ? (
    <span className="site-account__checking" role="status">Checking account…</span>
  ) : status === "authenticated" && session ? (
    <>
      <Link className="site-account__dashboard" href={dashboardPathForRole(session.user.role)}>
        My account
      </Link>
      <button className="site-account__signout" onClick={() => void signOut()} type="button">
        Sign out
      </button>
    </>
  ) : (
    <>
      <Link className="site-account__login" href="/login">Sign in</Link>
      <Link className="button button--small" href="/register">Create account</Link>
    </>
  );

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
          <div className="site-account">{accountLinks}</div>
        </nav>
        <details className="mobile-nav">
          <summary aria-label="Open navigation menu"><span /><span /><span /></summary>
          <nav aria-label="Mobile navigation">
            <Link href="/">Home</Link>
            <Link href="/#packages">Catering services</Link>
            <Link href="/#how-it-works">How it works</Link>
            <Link href="/packages">Explore packages</Link>
            <div className="mobile-nav__account">{accountLinks}</div>
          </nav>
        </details>
      </div>
      {signOutError ? (
        <p className="site-header__error" role="alert">{signOutError}</p>
      ) : null}
    </header>
  );
}
