import { z } from "zod";

export const PAYMENT_STATUSES = [
  "INITIATED",
  "PENDING",
  "SUCCESS",
  "FAILED",
  "CANCELLED",
] as const;

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid ID");

const billingDetailsSchema = z
  .object({
    address: z.string().trim().min(5).max(100),
    city: z.string().trim().min(2).max(50),
    postcode: z.string().trim().min(2).max(20),
    country: z.string().trim().min(2).max(50),
  })
  .strict();

export const initiatePaymentSchema = z
  .object({
    bookingId: objectIdSchema,
    billingDetails: billingDetailsSchema,
  })
  .strict();

export const paymentListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(PAYMENT_STATUSES).optional(),
    search: z.string().trim().max(100).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    sort: z.enum(["createdAsc", "createdDesc"]).default("createdDesc"),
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

export const gatewayCallbackSchema = z
  .object({
    tran_id: z.string().trim().min(1).max(100),
    status: z.string().trim().min(1).max(30),
    val_id: z.string().trim().max(100).optional(),
    amount: z.union([z.string().max(30), z.number().finite()]).optional(),
    currency: z.string().trim().max(10).optional(),
    verify_key: z.string().max(2000).optional(),
    verify_sign: z.string().max(256).optional(),
  })
  .passthrough();

export interface PaymentBookingEligibility {
  status: string;
  currency: string;
  totalAmount: number;
  payment?: { status?: string };
}

export interface PaymentAccessRecord {
  customerId: { toString(): string };
}

export interface GatewayValidationResult {
  status?: string;
  val_id?: string;
  tran_id?: string;
  amount?: string | number;
  currency_type?: string;
  currency?: string;
  store_id?: string;
  bank_tran_id?: string;
}

export interface GatewayCallbackValues {
  tran_id: string;
  val_id?: string;
  amount?: string | number;
  currency?: string;
}

export function isPaymentEligible(
  booking: PaymentBookingEligibility,
): boolean {
  return (
    booking.status === "COMPLETED" &&
    booking.currency === "BDT" &&
    Number.isFinite(booking.totalAmount) &&
    amountsMatch(booking.totalAmount, booking.totalAmount) &&
    booking.totalAmount >= 10 &&
    booking.totalAmount <= 500000 &&
    (booking.payment?.status === "UNPAID" ||
      booking.payment?.status === "FAILED")
  );
}

export function canAccessPayment(
  role: "CUSTOMER" | "MANAGER" | "ADMIN",
  userId: string,
  payment: PaymentAccessRecord,
): boolean {
  return role === "ADMIN" ||
    (role === "CUSTOMER" && payment.customerId.toString() === userId);
}

export function isPaymentPending(status: string): boolean {
  return status === "INITIATED" || status === "PENDING";
}

export function paymentSettlementDecision(
  currentStatus: string,
  outcome: "SUCCESS" | "FAILED" | "CANCELLED",
): "SETTLE" | "IDEMPOTENT" | "CONFLICT" {
  if (currentStatus === outcome) return "IDEMPOTENT";
  return isPaymentPending(currentStatus) ? "SETTLE" : "CONFLICT";
}

export function bookingPaymentStatusForOutcome(
  outcome: "SUCCESS" | "FAILED" | "CANCELLED",
): "PAID" | "FAILED" | "UNPAID" {
  if (outcome === "SUCCESS") return "PAID";
  return outcome === "FAILED" ? "FAILED" : "UNPAID";
}

function amountInMinorUnits(value: unknown): number | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const text = typeof value === "number" ? String(value) : value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return undefined;
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount > 500000) return undefined;
  return Math.round(amount * 100);
}

export function amountsMatch(left: unknown, right: unknown): boolean {
  const leftMinorUnits = amountInMinorUnits(left);
  const rightMinorUnits = amountInMinorUnits(right);
  return (
    leftMinorUnits !== undefined &&
    rightMinorUnits !== undefined &&
    leftMinorUnits === rightMinorUnits
  );
}

export function matchesGatewayValidation(
  expected: {
    transactionId: string;
    amount: number;
    currency: string;
    storeId: string;
  },
  callback: GatewayCallbackValues,
  validation: GatewayValidationResult,
): boolean {
  const status = validation.status?.toUpperCase();
  return (
    (status === "VALID" || status === "VALIDATED") &&
    Boolean(callback.val_id) &&
    validation.val_id === callback.val_id &&
    callback.tran_id === expected.transactionId &&
    validation.tran_id === expected.transactionId &&
    (callback.amount === undefined ||
      amountsMatch(callback.amount, expected.amount)) &&
    amountsMatch(validation.amount, expected.amount) &&
    (!callback.currency ||
      callback.currency.toUpperCase() === expected.currency) &&
    (validation.currency_type ?? validation.currency)?.toUpperCase() ===
      expected.currency &&
    (!validation.store_id || validation.store_id === expected.storeId)
  );
}
