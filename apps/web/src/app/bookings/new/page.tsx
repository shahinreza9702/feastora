import { notFound, redirect } from "next/navigation";
import { BookingRequestForm } from "@/components/booking-request-form";
import { fetchPackageById } from "@/lib/packages";

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ packageId?: string }>;
}) {
  const { packageId } = await searchParams;
  if (!packageId) redirect("/packages");
  const packageInfo = await fetchPackageById(packageId);
  if (!packageInfo) notFound();

  return <BookingRequestForm packageInfo={packageInfo} />;
}
