import { notFound } from "next/navigation";
import { ProfileView } from "@/components/profile-view";
import type { AppRole } from "@/lib/auth-client";

const roleBySegment: Record<string, AppRole> = {
  customer: "CUSTOMER",
  manager: "MANAGER",
  admin: "ADMIN",
};

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const { role } = await params;
  const appRole = roleBySegment[role];
  if (!appRole) notFound();

  return <ProfileView role={appRole} />;
}
