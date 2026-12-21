import { Category } from "../../models/category.model.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import type { AssistantCatalogPackage } from "./ai-assistant.service.ts";

const ignoredSearchTerms = new Set([
  "about",
  "affordable",
  "are",
  "and",
  "best",
  "budget",
  "cater",
  "catering",
  "catalog",
  "cheap",
  "cheaper",
  "cheapest",
  "compare",
  "cost",
  "expensive",
  "for",
  "from",
  "guest",
  "guests",
  "how",
  "included",
  "here",
  "lowest",
  "low",
  "make",
  "me",
  "menu",
  "need",
  "most",
  "one",
  "options",
  "option",
  "package",
  "packages",
  "people",
  "price",
  "prices",
  "premium",
  "recommend",
  "relevant",
  "show",
  "second",
  "suitable",
  "first",
  "previous",
  "under",
  "the",
  "this",
  "two",
  "what",
  "which",
  "with",
  "current",
  "feastora",
  "available",
  "per",
  "of",
]);

function searchTerms(query: string): string[] {
  return [
    ...new Set(
      (query.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
        .filter(
          (term) => !/^\d+$/.test(term) && !ignoredSearchTerms.has(term),
        )
        .slice(0, 5),
    ),
  ];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function categoryFields(value: unknown): {
  name?: string;
  description?: string;
} {
  if (!isRecord(value)) {
    return {};
  }
  const name = typeof value.name === "string" ? value.name : undefined;
  const description =
    "description" in value && typeof value.description === "string"
      ? value.description
      : undefined;
  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
  };
}

function mapMenuItems(value: unknown): AssistantCatalogPackage["menuItems"] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((menuItem) => {
    if (!isRecord(menuItem)) {
      return [];
    }
    if (typeof menuItem.name !== "string") return [];
    const description =
      "description" in menuItem && typeof menuItem.description === "string"
        ? menuItem.description
        : undefined;
    const foodCategory =
      "foodCategory" in menuItem && typeof menuItem.foodCategory === "string"
        ? menuItem.foodCategory
        : undefined;
    return [
      {
        name: menuItem.name,
        ...(description ? { description } : {}),
        ...(foodCategory ? { foodCategory } : {}),
      },
    ];
  });
}

export async function findRelevantPackages(
  query: string,
  guestCount?: number,
): Promise<AssistantCatalogPackage[]> {
  const categories = await Category.find({ isActive: true })
    .select("_id name description")
    .lean();
  if (categories.length === 0) return [];

  const terms = searchTerms(query);
  const categoryMatches = categories.filter((category) =>
    terms.some((term) =>
      `${category.name} ${category.description ?? ""}`
        .toLowerCase()
        .includes(term),
    ),
  );
  const matchingCategoryIds = categoryMatches.map((category) => category._id);
  const textConditions: Record<string, unknown>[] = terms.flatMap((term) => {
    const pattern = new RegExp(escapeRegex(term), "i");
    return [
      { name: pattern },
      { description: pattern },
      { additionalInfo: pattern },
      { "menuItems.name": pattern },
      { "menuItems.description": pattern },
    ];
  });
  if (matchingCategoryIds.length > 0) {
    textConditions.push({ categoryId: { $in: matchingCategoryIds } });
  }

  const filter = {
    isVisible: true,
    isAvailable: true,
    isDeleted: false,
    categoryId: { $in: categories.map((category) => category._id) },
    ...(guestCount ? { minimumGuests: { $lte: guestCount } } : {}),
    ...(terms.length > 0 && textConditions.length > 0
      ? { $or: textConditions }
      : {}),
  };
  const priceSort = /\b(cheapest|cheaper|affordable|budget|lowest|low cost)\b/i.test(
    query,
  )
    ? 1
    : /\b(premium|expensive|highest|most expensive)\b/i.test(query)
      ? -1
      : 1;
  const records: unknown[] = await CateringPackage.find(filter)
    .select(
      "name slug description categoryId pricePerPerson minimumGuests menuItems.name menuItems.description menuItems.foodCategory additionalInfo",
    )
    .populate({ path: "categoryId", select: "name description isActive" })
    .sort({ pricePerPerson: priceSort, name: 1 })
    .limit(20)
    .lean();

  return records.flatMap((record) => {
    if (!isRecord(record) || !("_id" in record)) return [];
    const fields = record;
    if (
      typeof fields.name !== "string" ||
      typeof fields.description !== "string" ||
      typeof fields.pricePerPerson !== "number" ||
      !Number.isFinite(fields.pricePerPerson) ||
      typeof fields.minimumGuests !== "number"
    ) {
      return [];
    }
    const category = categoryFields(fields.categoryId);
    return [
      {
        id: String(fields._id),
        ...(typeof fields.slug === "string" && fields.slug
          ? { slug: fields.slug }
          : {}),
        name: fields.name,
        description: fields.description,
        pricePerPerson: fields.pricePerPerson,
        minimumGuests: fields.minimumGuests,
        ...(category.name ? { categoryName: category.name } : {}),
        ...(category.description
          ? { categoryDescription: category.description }
          : {}),
        ...(typeof fields.additionalInfo === "string" && fields.additionalInfo
          ? { additionalInfo: fields.additionalInfo }
          : {}),
        menuItems: mapMenuItems(fields.menuItems),
      },
    ];
  });
}
