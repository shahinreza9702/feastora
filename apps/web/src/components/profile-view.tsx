"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { useAuthSession } from "@/lib/use-auth-session";
import type { AppRole } from "@/lib/auth-client";

const labels: Record<AppRole, string> = {
  CUSTOMER: "Customer",
  MANAGER: "Manager",
  ADMIN: "Administrator",
};

export function ProfileView({ role }: { role: AppRole }) {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();

  useEffect(() => {
    if (status === "authenticated" && session?.user.role !== role) {
      router.replace("/unauthorized");
    }
  }, [role, router, session, status]);

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session || session.user.role !== role) {
    return <AuthSessionLoading message="Checking your profile..." />;
  }

  return (
    <main className="profile-page">
      <div className="profile-page__inner">
        <Link className="back-link" href={`/dashboard/${role.toLowerCase()}`}>
          <ArrowLeft aria-hidden="true" size={16} /> Dashboard
        </Link>
        <section className="profile-card">
          <span className="eyebrow">{labels[role]} account</span>
          <h2>Profile</h2>
          <dl>
            <div><dt>Name</dt><dd>{session.user.name}</dd></div>
            <div><dt>Email</dt><dd>{session.user.email}</dd></div>
            <div><dt>Account type</dt><dd>{labels[role]}</dd></div>
            <div><dt>Email verification</dt><dd>{session.user.emailVerified ? "Verified" : "Not verified"}</dd></div>
          </dl>
          <p>Profile details are managed by your CaterPro account provider.</p>
        </section>
      </div>
    </main>
  );
}
