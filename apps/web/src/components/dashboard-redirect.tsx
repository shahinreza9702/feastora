"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { authClient, dashboardPathForRole } from "@/lib/auth-client";

export function DashboardRedirect() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  useEffect(() => {
    if (isPending) return;
    router.replace(session ? dashboardPathForRole(session.user.role) : "/login");
  }, [isPending, router, session]);

  return (
    <main className="auth-page">
      <div className="auth-loading" role="status">
        <LoaderCircle aria-hidden="true" className="auth-spinner" size={20} />
        Opening your account…
      </div>
    </main>
  );
}
