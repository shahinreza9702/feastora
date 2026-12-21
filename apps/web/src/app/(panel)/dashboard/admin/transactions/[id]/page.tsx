import { PaymentCenter } from "@/components/payment-center";

export default async function AdminTransactionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PaymentCenter role="ADMIN" paymentId={id} />;
}
