import { notFound } from "next/navigation";
import { PaymentCenter } from "@/components/payment-center";

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ role: string; id: string }>;
}) {
  const { role, id } = await params;
  if (role !== "customer" && role !== "manager" && role !== "admin") notFound();

  const paymentRole =
    role === "admin" ? "ADMIN" : role === "manager" ? "MANAGER" : "CUSTOMER";
  return (
    <PaymentCenter
      role={paymentRole}
      paymentId={id}
    />
  );
}
