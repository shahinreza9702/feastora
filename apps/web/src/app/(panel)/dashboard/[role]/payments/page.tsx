import { notFound } from "next/navigation";
import { PaymentCenter } from "@/components/payment-center";
import { PaymentsOverviewCenter } from "@/components/payments-overview-center";

export default async function PaymentsPage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const { role } = await params;
  if (role !== "customer" && role !== "manager" && role !== "admin") notFound();

  if (role === "admin") return <PaymentsOverviewCenter role="ADMIN" />;
  if (role === "manager") return <PaymentsOverviewCenter role="MANAGER" />;
  return <PaymentCenter role="CUSTOMER" />;
}
