import { notFound } from "next/navigation";
import { PaymentCenter } from "@/components/payment-center";

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ role: string; id: string }>;
}) {
  const { role, id } = await params;
  if (role !== "customer" && role !== "admin") notFound();

  return (
    <PaymentCenter
      role={role === "admin" ? "ADMIN" : "CUSTOMER"}
      paymentId={id}
    />
  );
}
