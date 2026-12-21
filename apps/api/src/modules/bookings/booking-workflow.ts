import { z } from "zod";
import type { AuthRole } from "../../auth/roles.ts";

export const BOOKING_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "REJECTED",
  "CANCELLED",
  "COMPLETED",
] as const;

export const BOOKING_PAYMENT_STATUSES = [
  "UNPAID",
  "PENDING",
  "PAID",
  "FAILED",
  "REFUNDED",
] as const;

export const EVENT_PROGRESS_STATUSES = [
  "NOT_STARTED",
  "PREPARATION",
  "IN_PROGRESS",
  "COMPLETED",
] as const;

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid ID");

export const createBookingSchema = z
  .object({
    packageId: objectIdSchema,
    contactPhone: z
      .string()
      .trim()
      .min(7)
      .max(25)
      .regex(/^[+0-9().\-\s]+$/),
    event: z
      .object({
        title: z.string().trim().min(3).max(120),
        type: z.enum([
          "WEDDING",
          "BIRTHDAY",
          "CORPORATE",
          "PRIVATE_PARTY",
          "OTHER",
        ]),
        startsAt: z.string().datetime({ offset: true }),
        endsAt: z.string().datetime({ offset: true }),
        location: z.string().trim().min(5).max(1000),
        guestCount: z.number().int().min(1).max(5000),
        requirements: z.string().trim().max(2000).optional().default(""),
      })
      .strict(),
  })
  .strict()
  .superRefine(({ event }, context) => {
    const startsAt = new Date(event.startsAt);
    const endsAt = new Date(event.endsAt);
    if (startsAt <= new Date()) {
      context.addIssue({
        code: "custom",
        path: ["event", "startsAt"],
        message: "Event start must be in the future",
      });
    }
    if (endsAt <= startsAt) {
      context.addIssue({
        code: "custom",
        path: ["event", "endsAt"],
        message: "Event end must be after its start",
      });
    }
  });

export const bookingListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(BOOKING_STATUSES).optional(),
    paymentStatus: z.enum(BOOKING_PAYMENT_STATUSES).optional(),
    search: z.string().trim().max(100).optional(),
    customerId: objectIdSchema.optional(),
    managerId: objectIdSchema.optional(),
    issue: z.enum(["OPEN", "RESOLVED"]).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    sort: z.enum(["eventAsc", "eventDesc", "createdDesc"]).default("createdDesc"),
  })
  .strict()
  .superRefine(({ from, to }, context) => {
    if (from && to && from > to) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "End date must be on or after start date",
      });
    }
  });

export const actionNoteSchema = z
  .object({ note: z.string().trim().max(500).optional().default("") })
  .strict();

export const issueReviewSchema = z
  .object({
    status: z.enum(["OPEN", "RESOLVED"]),
    note: z.string().trim().max(1000).optional().default(""),
  })
  .strict()
  .superRefine(({ status, note }, context) => {
    if (status === "OPEN" && note.length < 3) {
      context.addIssue({
        code: "custom",
        path: ["note"],
        message: "Describe the reported issue or fraud concern",
      });
    }
  });

export const cancellationSchema = z
  .object({ reason: z.string().trim().max(500).optional().default("") })
  .strict();

export const progressSchema = z
  .object({
    progressStatus: z.enum(EVENT_PROGRESS_STATUSES),
    note: z.string().trim().max(500).optional().default(""),
  })
  .strict();

export function calculateBookingTotal(
  pricePerPerson: number,
  guestCount: number,
): number {
  return Math.round(pricePerPerson * guestCount * 100) / 100;
}

export function nextProgressStatus(
  current: (typeof EVENT_PROGRESS_STATUSES)[number],
): (typeof EVENT_PROGRESS_STATUSES)[number] | undefined {
  const index = EVENT_PROGRESS_STATUSES.indexOf(current);
  if (index < 0) return undefined;
  return EVENT_PROGRESS_STATUSES[index + 1];
}

export function canProgressBooking(
  bookingStatus: string,
  currentProgress: (typeof EVENT_PROGRESS_STATUSES)[number],
  requestedProgress: (typeof EVENT_PROGRESS_STATUSES)[number],
): boolean {
  return (
    bookingStatus === "CONFIRMED" &&
    nextProgressStatus(currentProgress) === requestedProgress
  );
}

export function canManagerRespond(status: string): boolean {
  return status === "PENDING";
}

export function isActiveManager(
  user: {
    role?: string;
    banned?: boolean | null;
    banExpires?: Date | null;
  },
  now = new Date(),
): boolean {
  if (user.role !== "MANAGER") return false;
  return user.banned !== true || Boolean(user.banExpires && user.banExpires <= now);
}

export function canAccessBooking(
  role: AuthRole,
  userId: string,
  booking: { customerId: { toString(): string }; managerId: { toString(): string } },
): boolean {
  if (role === "ADMIN") return true;
  if (role === "MANAGER") return booking.managerId.toString() === userId;
  return booking.customerId.toString() === userId;
}

export function canCustomerCancel(status: string): boolean {
  return status === "PENDING";
}
