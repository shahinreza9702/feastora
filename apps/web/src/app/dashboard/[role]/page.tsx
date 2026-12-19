import { notFound } from "next/navigation";
import { ProtectedDashboard } from "@/components/protected-dashboard";
import type { AppRole } from "@/lib/auth-client";

const roleBySegment: Record<string, AppRole> = {
  customer: "CUSTOMER",
  manager: "MANAGER",
  admin: "ADMIN",
};

export default async function RoleDashboardPage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const { role } = await params;
  const appRole = roleBySegment[role];
  if (!appRole) notFound();

  return <ProtectedDashboard role={appRole} />;
}
