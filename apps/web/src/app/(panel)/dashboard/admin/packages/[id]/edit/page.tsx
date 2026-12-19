import { PackageForm } from "@/components/package-form";

export default async function AdminEditPackagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PackageForm key={id} packageId={id} role="ADMIN" />;
}
