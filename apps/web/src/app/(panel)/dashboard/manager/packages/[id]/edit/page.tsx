import { PackageForm } from "@/components/package-form";

export default async function ManagerEditPackagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PackageForm key={id} packageId={id} role="MANAGER" />;
}
