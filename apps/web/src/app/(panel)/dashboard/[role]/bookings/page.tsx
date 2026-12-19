import { notFound } from "next/navigation";
import { BookingCenter } from "@/components/booking-center";
import type { AppRole } from "@/lib/auth-client";

const roles: Record<string, AppRole> = {
  customer: "CUSTOMER",
  manager: "MANAGER",
  admin: "ADMIN",
};

export default async function BookingsPage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const { role } = await params;
  const appRole = roles[role];
  if (!appRole) notFound();

  return <BookingCenter role={appRole} />;
}
