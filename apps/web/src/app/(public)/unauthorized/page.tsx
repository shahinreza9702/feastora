import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Account access | CaterPro",
  robots: { index: false, follow: false },
};

export default function UnauthorizedPage() {
  return (
    <main className="not-found">
      <span className="eyebrow">Account access</span>
      <h1>We could not confirm this account role.</h1>
      <p>Sign in again or contact a CaterPro administrator for help.</p>
      <div className="error-actions">
        <Link className="button" href="/login">Sign in</Link>
        <Link className="button button--quiet" href="/">Return home</Link>
      </div>
    </main>
  );
}
