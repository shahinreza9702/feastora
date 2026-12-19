import { notFound } from "next/navigation";
import { BookingCenter } from "@/components/booking-center";
import type { AppRole } from "@/lib/auth-client";

const roles: Record<string, AppRole> = {
  customer: "CUSTOMER",
  manager: "MANAGER",
  admin: "ADMIN",
};

export default async function BookingDetailPage({
  params,
}: {
  params: Promise<{ role: string; id: string }>;
}) {
  const { role, id } = await params;
  const appRole = roles[role];
  if (!appRole) notFound();

  return <BookingCenter role={appRole} bookingId={id} />;
}
