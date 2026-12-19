import { notFound } from "next/navigation";
import { PaymentCenter } from "@/components/payment-center";

export default async function PaymentsPage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const { role } = await params;
  if (role !== "customer" && role !== "admin") notFound();

  return <PaymentCenter role={role === "admin" ? "ADMIN" : "CUSTOMER"} />;
}
