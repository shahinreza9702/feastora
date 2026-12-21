import type { CSSProperties } from "react";

export type PackageCategory = {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  image?: string;
};

export type PublicManagerInfo = {
  id: string;
  name: string;
  image: string;
  businessName: string;
  businessDescription: string;
  businessImage: string;
  businessAddress: string;
  contactNumber: string;
  serviceArea: string;
};

export type CateringPackage = {
  _id: string;
  slug: string;
  name: string;
  description: string;
  categoryId: PackageCategory;
  image: string;
  gallery?: string[];
  pricePerPerson: number;
  minimumGuests: number;
  additionalInfo?: string;
  managerId?: string;
  manager?: PublicManagerInfo | null;
  menuItems: Array<{
    name: string;
    foodCategory: string;
    description?: string;
    image?: string;
  }>;
};

export type PackageList = {
  items: CateringPackage[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type PackageQuery = {
  search?: string;
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  sort?: "priceAsc" | "priceDesc";
  page?: number;
  pageSize?: number;
  featured?: boolean;
};

export async function fetchPackageById(
  id: string,
  signal?: AbortSignal,
): Promise<CateringPackage | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";
  const response = await fetch(
    `${apiUrl.replace(/\/$/, "")}/packages/${encodeURIComponent(id)}`,
    { cache: "no-store", signal },
  );
  if (response.status === 404) return null;

  const result = (await response.json()) as {
    success: boolean;
    data?: CateringPackage;
    message?: string;
  };
  if (!response.ok || !result.success || !result.data) {
    throw new Error(result.message ?? "Unable to load this catering package.");
  }
  return result.data;
}

export async function fetchCategories(signal?: AbortSignal): Promise<PackageCategory[]> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/categories`, { signal });
  const result = (await response.json()) as {
    success: boolean;
    data?: PackageCategory[];
    message?: string;
  };

  if (!response.ok || !result.success || !result.data) {
    throw new Error(result.message ?? "Catering categories could not be loaded.");
  }

  return result.data;
}

export async function fetchPackages(
  query: PackageQuery = {},
  signal?: AbortSignal,
): Promise<PackageList> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";
  const url = new URL(`${apiUrl.replace(/\/$/, "")}/packages`);

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, { signal });
  const result = (await response.json()) as {
    success: boolean;
    data?: PackageList;
    message?: string;
  };

  if (!response.ok || !result.success || !result.data) {
    throw new Error(result.message ?? "Packages could not be loaded.");
  }

  return result.data;
}

export function formatPrice(amount: number): string {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function imageBackground(value?: string): CSSProperties | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return { backgroundImage: `url(${JSON.stringify(url.href)})` };
  } catch {
    return undefined;
  }
}
