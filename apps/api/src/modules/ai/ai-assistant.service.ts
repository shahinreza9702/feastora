import { z } from "zod";

const chatMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(1000),
  })
  .strict();

export const aiChatRequestSchema = z
  .object({
    messages: z.array(chatMessageSchema).min(1).max(8),
  })
  .strict()
  .refine(
    ({ messages }) => messages[messages.length - 1]?.role === "user",
    "The final conversation message must be from the user",
  )
  .refine(
    ({ messages }) =>
      messages.reduce((length, message) => length + message.content.length, 0) <=
      5000,
    "Conversation content is too long",
  );

export const assistantIntentSchema = z.enum([
  "recommendations",
  "comparison",
  "package_details",
  "clarification",
  "booking_process",
  "payment_rules",
  "private_data",
  "general",
  "out_of_scope",
]);

export const assistantPlanSchema = z
  .object({
    intent: assistantIntentSchema,
    packageIds: z.array(z.string().max(64)).max(3),
  })
  .strict();

export type AssistantIntent = z.infer<typeof assistantIntentSchema>;
export type AssistantPlan = z.infer<typeof assistantPlanSchema>;
export type AssistantMessage = z.infer<typeof chatMessageSchema>;

export interface AssistantCatalogPackage {
  id: string;
  slug?: string;
  name: string;
  description: string;
  pricePerPerson: number;
  minimumGuests: number;
  categoryName?: string;
  categoryDescription?: string;
  additionalInfo?: string;
  menuItems: Array<{
    name: string;
    description?: string;
    foodCategory?: string;
  }>;
}

export interface AssistantPlanInput {
  messages: AssistantMessage[];
  catalog: AssistantCatalogPackage[];
  guestCount?: number;
}

export interface AssistantPackageResult extends AssistantCatalogPackage {
  estimatedTotal?: number;
}

export interface AssistantChatResult {
  reply: string;
  packages: AssistantPackageResult[];
  guestCount?: number;
}

export class AssistantUnavailableError extends Error {
  constructor() {
    super("The AI assistant is currently unavailable. Please try again later.");
    this.name = "AssistantUnavailableError";
  }
}

export function extractGuestCount(message: string): number | undefined {
  const match =
    /\b(?:for|with|serving|serve)\s+(\d{1,5})\s+(?:guests?|people|persons?)\b/i.exec(
      message,
    ) ??
    /\b(\d{1,5})\s+(?:guests?|people|persons?)\b/i.exec(message);
  if (!match) return undefined;
  const count = Number(match[1]);
  return Number.isInteger(count) && count >= 1 && count <= 5000
    ? count
    : undefined;
}

export function redactSensitiveText(value: string): string {
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "[redacted token]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted token]")
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      "[redacted email]",
    )
    .replace(/(?<!\w)\+?\d[\d\s().-]{6,}\d(?!\w)/g, "[redacted number]");
}

function packageEstimate(
  pricePerPerson: number,
  guestCount: number,
): number {
  return Math.round((pricePerPerson * guestCount + Number.EPSILON) * 100) / 100;
}

function getReply(
  intent: AssistantIntent,
  packages: AssistantPackageResult[],
  guestCount: number | undefined,
): string {
  switch (intent) {
    case "recommendations":
      if (packages.length === 0) {
        return guestCount
          ? `I couldn't find a listed package with a minimum guest requirement of ${guestCount} or fewer. Package records do not show event-date availability.`
          : "I couldn't find matching packages in the current catalog. Try browsing the package catalog or changing your search.";
      }
      return guestCount
        ? `Here are catalog options for ${guestCount} guests: ${packages.map((item) => item.name).join(", ")}. Estimates use each listed price per person and are not a booking quote. The catalog does not show availability for a specific event date.`
        : `Here are relevant options from the current Feastora catalog: ${packages.map((item) => item.name).join(", ")}.`;
    case "comparison":
      return packages.length > 0
        ? `Here is a comparison of ${packages.map((item) => item.name).join(", ")} using details currently listed in the catalog.`
        : "I couldn't find those packages in the current catalog to compare.";
    case "package_details":
      return packages.length > 0
        ? `Here are the details currently listed for ${packages.map((item) => item.name).join(", ")}. Anything not shown in the catalog is not available for me to confirm.`
        : "I couldn't identify that package in the active catalog, so I can't confirm its menu or features.";
    case "clarification":
      return "Which Feastora package would you like me to describe? You can name it or open a package from the catalog.";
    case "booking_process":
      return "To request catering, open a package and submit your event details. The manager assigned to that package reviews the request; it is confirmed only after the manager accepts it. This assistant cannot create or confirm bookings.";
    case "payment_rules":
      return "Payment can be initiated after a booking is marked COMPLETED. Checkout uses SSLCommerz, and Feastora records payment only after server-side provider verification. This assistant cannot start or confirm a payment.";
    case "private_data":
      return "I can't access personal booking or payment records. Sign in and check the relevant section of your Feastora dashboard for their current status.";
    case "out_of_scope":
      return "I can help with Feastora packages, menus, guest-count estimates, booking steps, and payment rules.";
    case "general":
      return "Ask me to recommend or compare packages, check a listed menu, estimate a package total for your guest count, or explain Feastora's booking and payment steps.";
  }
}

export async function answerCustomerChat(
  messages: AssistantMessage[],
  dependencies: {
    findPackages: (
      query: string,
      guestCount?: number,
    ) => Promise<AssistantCatalogPackage[]>;
    generatePlan: (
      input: AssistantPlanInput,
    ) => Promise<AssistantPlan>;
  },
): Promise<AssistantChatResult> {
  const latestMessage = messages[messages.length - 1]?.content ?? "";
  const guestCount = extractGuestCount(latestMessage);
  const searchContext = [
    latestMessage,
    ...messages.slice(0, -1).reverse().map((message) => message.content),
  ].join(" ");
  const catalog = await dependencies.findPackages(searchContext, guestCount);
  const plan = assistantPlanSchema.parse(
    await dependencies.generatePlan({
      messages: messages.map((message) => ({
        ...message,
        content: redactSensitiveText(message.content),
      })),
      catalog: catalog.map((item) => ({
        ...item,
        name: redactSensitiveText(item.name),
        description: redactSensitiveText(item.description),
        ...(item.categoryName
          ? { categoryName: redactSensitiveText(item.categoryName) }
          : {}),
        ...(item.categoryDescription
          ? { categoryDescription: redactSensitiveText(item.categoryDescription) }
          : {}),
        ...(item.additionalInfo
          ? { additionalInfo: redactSensitiveText(item.additionalInfo) }
          : {}),
        menuItems: item.menuItems.map((menuItem) => ({
          ...menuItem,
          name: redactSensitiveText(menuItem.name),
          ...(menuItem.description
            ? { description: redactSensitiveText(menuItem.description) }
            : {}),
          ...(menuItem.foodCategory
            ? { foodCategory: redactSensitiveText(menuItem.foodCategory) }
            : {}),
        })),
      })),
      ...(guestCount ? { guestCount } : {}),
    }),
  );

  const candidatesById = new Map(catalog.map((item) => [item.id, item]));
  const selectedIds = [...new Set(plan.packageIds)].filter((id) =>
    candidatesById.has(id),
  );
  const shouldShowPackages = [
    "recommendations",
    "comparison",
    "package_details",
  ].includes(plan.intent);
  const selectedPackages = shouldShowPackages
    ? (selectedIds.length > 0
        ? selectedIds
        : plan.intent === "package_details"
          ? []
          : catalog.slice(0, 3).map((item) => item.id)
      )
        .map((id) => candidatesById.get(id))
        .filter((item): item is AssistantCatalogPackage => item !== undefined)
        .map((item) => ({
          ...item,
          ...(guestCount
            ? { estimatedTotal: packageEstimate(item.pricePerPerson, guestCount) }
            : {}),
        }))
    : [];

  return {
    reply: getReply(plan.intent, selectedPackages, guestCount),
    packages: selectedPackages,
    ...(guestCount ? { guestCount } : {}),
  };
}
