import mongoose from "mongoose";
import { Booking } from "../../models/booking.model.ts";
import { Payment } from "../../models/payment.model.ts";
import {
  PaymentConflictError,
  settlePayment,
  type PaymentOutcome,
} from "./payment-settlement.service.ts";
import {
  amountsMatch,
  type GatewayValidationResult,
} from "./payment-workflow.ts";
import {
  SSLCommerzClient,
  SSLCommerzError,
  type GatewayTransactionQueryResult,
  type SSLCommerzSettings,
} from "./sslcommerz.service.ts";

export const RECONCILIATION_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "UNRESOLVED",
  "RESOLVED",
  "EXHAUSTED",
] as const;

export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export interface ReconciliationConfig {
  enabled: boolean;
  intervalMs: number;
  batchSize: number;
  maxAttempts: number;
  retryBaseDelayMs: number;
  retryMaxDelayMs: number;
  leaseMs: number;
}

const DEFAULT_RECONCILIATION_LEASE_MS = 120_000;

function parseBooleanEnv(
  value: string | undefined,
  name: string,
  defaultValue: boolean,
): boolean {
  if (value === undefined || value.trim() === "") return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  throw new Error(`${name} must be either true or false`);
}

function parseIntegerEnv(
  value: string | undefined,
  name: string,
  defaultValue: number,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined || value.trim() === "") return defaultValue;
  if (!/^\d+$/.test(value.trim())) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  const parsed = Number(value.trim());
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}

export function loadReconciliationConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ReconciliationConfig {
  const enabled = parseBooleanEnv(
    environment.PAYMENT_RECONCILIATION_ENABLED,
    "PAYMENT_RECONCILIATION_ENABLED",
    true,
  );
  const intervalMs = parseIntegerEnv(
    environment.PAYMENT_RECONCILIATION_INTERVAL_MS,
    "PAYMENT_RECONCILIATION_INTERVAL_MS",
    300_000,
    10_000,
    3_600_000,
  );
  const batchSize = parseIntegerEnv(
    environment.PAYMENT_RECONCILIATION_BATCH_SIZE,
    "PAYMENT_RECONCILIATION_BATCH_SIZE",
    10,
    1,
    100,
  );
  const maxAttempts = parseIntegerEnv(
    environment.PAYMENT_RECONCILIATION_MAX_ATTEMPTS,
    "PAYMENT_RECONCILIATION_MAX_ATTEMPTS",
    5,
    1,
    20,
  );
  const retryBaseDelayMs = parseIntegerEnv(
    environment.PAYMENT_RECONCILIATION_RETRY_BASE_MS,
    "PAYMENT_RECONCILIATION_RETRY_BASE_MS",
    60_000,
    1_000,
    3_600_000,
  );
  const retryMaxDelayMs = parseIntegerEnv(
    environment.PAYMENT_RECONCILIATION_RETRY_MAX_MS,
    "PAYMENT_RECONCILIATION_RETRY_MAX_MS",
    900_000,
    1_000,
    86_400_000,
  );
  if (retryMaxDelayMs < retryBaseDelayMs) {
    throw new Error(
      "PAYMENT_RECONCILIATION_RETRY_MAX_MS must be greater than or equal to PAYMENT_RECONCILIATION_RETRY_BASE_MS",
    );
  }
  return {
    enabled,
    intervalMs,
    batchSize,
    maxAttempts,
    retryBaseDelayMs,
    retryMaxDelayMs,
    leaseMs: DEFAULT_RECONCILIATION_LEASE_MS,
  };
}

export interface ReconciliationPaymentRecord {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  transactionId: string;
  provider?: string;
  amount: number;
  currency: string;
  paymentStatus: string;
  gatewayStatus?: string;
  gatewayValidationId?: string;
  gatewayTransactionId?: string;
  failureReason?: string;
  validatedAt?: Date;
  processedAt?: Date;
  completedAt?: Date;
  reconciliationStatus?: string;
  reconciliationAttempts?: number;
  lastReconciliationAt?: Date;
  nextReconciliationAt?: Date;
  reconciliationFailureReason?: string;
}

export interface ReconciliationBookingRecord {
  _id?: { toString(): string };
  customerId?: { toString(): string };
  bookingReference?: string;
  status?: string;
  currency?: string;
  totalAmount?: number;
  payment?: {
    status?: string;
    provider?: string;
    providerReference?: string;
    paymentId?: { toString(): string } | null;
    activePaymentId?: { toString(): string } | null;
    transactionId?: string;
    paidAt?: Date;
  };
}

export type ReconciliationGatewayClient = Pick<
  SSLCommerzClient,
  "validateTransaction" | "queryTransactionByTransactionId"
>;

export type PaymentReconciliationResult =
  | {
      status: "SETTLED";
      attempts: number;
      outcome: PaymentOutcome;
      repaired?: boolean;
    }
  | {
      status: "UNRESOLVED";
      reason: string;
      attempts: number;
      nextReconciliationAt: Date;
    }
  | {
      status: "EXHAUSTED";
      reason: string;
      attempts: number;
      nextReconciliationAt?: undefined;
    }
  | { status: "SKIPPED"; reason: string };

export interface ReconciliationRunSummary {
  scanned: number;
  processed: number;
  settled: number;
  unresolved: number;
  skipped: number;
}

type GatewayVerificationResult =
  | {
      ok: true;
      validationStatus: string;
      valId: string;
      gatewayTransactionId?: string;
    }
  | { ok: false; reason: string };

function normalizedText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizedStatus(value: unknown): string {
  return normalizedText(value).toUpperCase();
}

export function isValidGatewayToken(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,100}$/.test(value);
}

function gatewayNonSuccessReason(status: string): string {
  if (status === "FAILED") return "Gateway reports transaction as FAILED";
  if (status === "CANCELLED") return "Gateway reports transaction as CANCELLED";
  if (status === "PENDING") return "Gateway reports transaction as PENDING";
  if (status === "INVALID_TRANSACTION") return "Gateway validation was rejected";
  return "Gateway validation status was not successful";
}

function safeFailureReason(reason: string): string {
  return reason.replace(/[\r\n\t]+/g, " ").trim().slice(0, 200);
}

function presentAmount(value: unknown): boolean {
  return (
    value !== undefined &&
    value !== null &&
    String(value).trim() !== ""
  );
}

export function verifyGatewayQueryElement(
  payment: Pick<
    ReconciliationPaymentRecord,
    "transactionId" | "amount" | "currency"
  >,
  settings: Pick<SSLCommerzSettings, "storeId">,
  element: GatewayValidationResult,
  expectedValId: string,
): { ok: true } | { ok: false; reason: string } {
  const status = normalizedStatus(element.status);
  if (!status) {
    return { ok: false, reason: "Gateway transaction response was incomplete" };
  }
  if (status !== "VALID" && status !== "VALIDATED") {
    return { ok: false, reason: gatewayNonSuccessReason(status) };
  }
  if (normalizedText(element.tran_id) !== payment.transactionId) {
    return { ok: false, reason: "Gateway transaction ID did not match" };
  }
  if (normalizedText(element.val_id) !== expectedValId) {
    return { ok: false, reason: "Gateway validation ID did not match" };
  }
  const storeId = normalizedText(element.store_id);
  if (storeId && storeId !== settings.storeId) {
    return { ok: false, reason: "Gateway store did not match" };
  }
  if (!presentAmount(element.amount)) {
    return { ok: false, reason: "Gateway transaction response was incomplete" };
  }
  if (!amountsMatch(element.amount, payment.amount)) {
    return { ok: false, reason: "Gateway amount did not match" };
  }
  const currency =
    normalizedText(element.currency_type) || normalizedText(element.currency);
  if (!currency) {
    return { ok: false, reason: "Gateway transaction response was incomplete" };
  }
  if (currency.toUpperCase() !== payment.currency.toUpperCase()) {
    return { ok: false, reason: "Gateway currency did not match" };
  }
  return { ok: true };
}

export function verifyGatewayValidation(
  payment: Pick<
    ReconciliationPaymentRecord,
    "transactionId" | "amount" | "currency"
  >,
  settings: Pick<SSLCommerzSettings, "storeId">,
  validation: GatewayValidationResult,
  expectedValId: string,
): { ok: true; validationStatus: string } | { ok: false; reason: string } {
  const status = normalizedStatus(validation.status);
  if (!status) {
    return { ok: false, reason: "Gateway validation response was incomplete" };
  }
  if (status !== "VALID" && status !== "VALIDATED") {
    return { ok: false, reason: gatewayNonSuccessReason(status) };
  }
  const validationId = normalizedText(validation.val_id);
  if (!validationId) {
    return { ok: false, reason: "Gateway validation response was incomplete" };
  }
  if (validationId !== expectedValId) {
    return { ok: false, reason: "Gateway validation ID did not match" };
  }
  const transactionId = normalizedText(validation.tran_id);
  if (!transactionId) {
    return { ok: false, reason: "Gateway validation response was incomplete" };
  }
  if (transactionId !== payment.transactionId) {
    return { ok: false, reason: "Gateway transaction ID did not match" };
  }
  const storeId = normalizedText(validation.store_id);
  if (storeId && storeId !== settings.storeId) {
    return { ok: false, reason: "Gateway store did not match" };
  }
  if (!presentAmount(validation.amount)) {
    return { ok: false, reason: "Gateway validation response was incomplete" };
  }
  if (!amountsMatch(validation.amount, payment.amount)) {
    return { ok: false, reason: "Gateway amount did not match" };
  }
  const currency =
    normalizedText(validation.currency_type) ||
    normalizedText(validation.currency);
  if (!currency) {
    return { ok: false, reason: "Gateway validation response was incomplete" };
  }
  if (currency.toUpperCase() !== payment.currency.toUpperCase()) {
    return { ok: false, reason: "Gateway currency did not match" };
  }
  return { ok: true, validationStatus: status };
}

export function bookingEligibilityForReconciliation(
  payment: Pick<
    ReconciliationPaymentRecord,
    "_id" | "bookingId" | "customerId" | "transactionId" | "amount" | "currency"
  >,
  booking: ReconciliationBookingRecord | null | undefined,
  options: { allowPaidBooking?: boolean } = {},
): { ok: true } | { ok: false; reason: string } {
  if (!booking) {
    return { ok: false, reason: "Booking record was not found" };
  }
  if (
    booking._id &&
    booking._id.toString() !== payment.bookingId.toString()
  ) {
    return { ok: false, reason: "Booking record did not match the payment" };
  }
  const bookingCustomerId = booking.customerId?.toString();
  if (!bookingCustomerId || bookingCustomerId !== payment.customerId.toString()) {
    return { ok: false, reason: "Booking ownership did not match the payment" };
  }
  if (booking.status !== "COMPLETED") {
    return { ok: false, reason: "Booking is not completed" };
  }
  if (booking.currency !== payment.currency) {
    return { ok: false, reason: "Booking currency did not match the payment" };
  }
  if (!amountsMatch(booking.totalAmount, payment.amount)) {
    return { ok: false, reason: "Booking amount did not match the payment" };
  }
  const bookingPayment = booking.payment;
  if (!bookingPayment) {
    return { ok: false, reason: "Booking is not linked to this payment" };
  }
  const expectedPaymentId = payment._id.toString();
  const linkedPaymentId = bookingPayment.paymentId?.toString();
  const activePaymentId = bookingPayment.activePaymentId?.toString();
  if (!activePaymentId) {
    return { ok: false, reason: "Booking is not linked to this payment" };
  }
  if (
    activePaymentId !== expectedPaymentId ||
    (linkedPaymentId && linkedPaymentId !== expectedPaymentId)
  ) {
    return { ok: false, reason: "Booking is linked to a different payment" };
  }
  if (
    !bookingPayment.transactionId ||
    bookingPayment.transactionId !== payment.transactionId
  ) {
    return {
      ok: false,
      reason: "Booking transaction ID did not match the payment",
    };
  }
  if (bookingPayment.status === "PAID") {
    if (!options.allowPaidBooking) {
      return { ok: false, reason: "Booking is already marked as paid" };
    }
  } else if (
    bookingPayment.status !== "PENDING" &&
    bookingPayment.status !== "UNPAID" &&
    bookingPayment.status !== "FAILED"
  ) {
    return {
      ok: false,
      reason: "Booking payment status is not eligible for reconciliation",
    };
  }
  return { ok: true };
}

export interface SuccessfulPaymentRepairAssessment {
  needsRepair: boolean;
  reasons: string[];
}

function isDateValue(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

export function assessSuccessfulPaymentRepair(
  payment: ReconciliationPaymentRecord,
  booking: ReconciliationBookingRecord,
): SuccessfulPaymentRepairAssessment {
  const reasons: string[] = [];
  const bookingPayment = booking.payment;
  if (bookingPayment?.status !== "PAID") {
    reasons.push("Booking payment status is not PAID");
  }
  if (!isDateValue(bookingPayment?.paidAt)) {
    reasons.push("Booking paid timestamp is missing");
  }
  if (bookingPayment?.provider !== "SSLCOMMERZ") {
    reasons.push("Booking payment provider needs repair");
  }
  if (bookingPayment?.providerReference !== payment.transactionId) {
    reasons.push("Booking provider reference needs repair");
  }
  const gatewayStatus = normalizedStatus(payment.gatewayStatus);
  if (gatewayStatus !== "VALID" && gatewayStatus !== "VALIDATED") {
    reasons.push("Gateway validation status is missing");
  }
  const gatewayValidationId = normalizedText(payment.gatewayValidationId);
  if (
    !gatewayValidationId ||
    !isValidGatewayToken(gatewayValidationId)
  ) {
    reasons.push("Gateway validation ID is missing");
  }
  if (!isDateValue(payment.validatedAt)) {
    reasons.push("Validation timestamp is missing");
  }
  if (!isDateValue(payment.processedAt)) {
    reasons.push("Processing timestamp is missing");
  }
  if (!isDateValue(payment.completedAt)) {
    reasons.push("Completion timestamp is missing");
  }
  if (normalizedText(payment.failureReason)) {
    reasons.push("Payment failure reason needs clearing");
  }
  if (
    payment.reconciliationStatus === "IN_PROGRESS" ||
    payment.reconciliationStatus === "UNRESOLVED" ||
    payment.reconciliationStatus === "EXHAUSTED"
  ) {
    reasons.push("Reconciliation status is unresolved");
  }
  return { needsRepair: reasons.length > 0, reasons };
}

export function calculateRetryDelayMs(
  attempts: number,
  config: Pick<ReconciliationConfig, "retryBaseDelayMs" | "retryMaxDelayMs">,
): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 30));
  return Math.min(
    config.retryMaxDelayMs,
    Math.round(config.retryBaseDelayMs * 2 ** exponent),
  );
}

export function buildDuePaymentFilter(
  now: Date,
  maxAttempts: number,
): Record<string, unknown> {
  return {
    paymentStatus: { $in: ["INITIATED", "PENDING"] },
    $and: [
      {
        $or: [
          { nextReconciliationAt: { $exists: false } },
          { nextReconciliationAt: null },
          { nextReconciliationAt: { $lte: now } },
        ],
      },
      {
        $or: [
          { reconciliationStatus: { $exists: false } },
          {
            reconciliationStatus: {
              $in: ["NOT_STARTED", "UNRESOLVED", "IN_PROGRESS"],
            },
          },
        ],
      },
      {
        $or: [
          { reconciliationAttempts: { $exists: false } },
          { reconciliationAttempts: { $lt: maxAttempts } },
        ],
      },
    ],
  };
}

export interface PaymentReconciliationOptions {
  settings: SSLCommerzSettings;
  config: ReconciliationConfig;
  client?: ReconciliationGatewayClient;
  now?: () => Date;
}

export class PaymentReconciliationService {
  private readonly settings: SSLCommerzSettings;
  private readonly config: ReconciliationConfig;
  private readonly client: ReconciliationGatewayClient;
  private readonly now: () => Date;

  constructor(options: PaymentReconciliationOptions) {
    this.settings = options.settings;
    this.config = options.config;
    this.client =
      options.client ?? new SSLCommerzClient(options.settings);
    this.now = options.now ?? (() => new Date());
  }

  async runBatch(
    options: { shouldStop?: () => boolean } = {},
  ): Promise<ReconciliationRunSummary> {
    const now = this.now();
    const filter = buildDuePaymentFilter(now, this.config.maxAttempts);
    const candidates = (await Payment.find(filter)
      .sort({ nextReconciliationAt: 1, createdAt: 1 })
      .limit(this.config.batchSize)
      .select("_id")
      .lean()) as unknown as Array<{ _id: mongoose.Types.ObjectId }>;
    const summary: ReconciliationRunSummary = {
      scanned: candidates.length,
      processed: 0,
      settled: 0,
      unresolved: 0,
      skipped: 0,
    };
    for (const candidate of candidates) {
      if (options.shouldStop?.()) break;
      const result = await this.reconcilePayment(candidate._id);
      summary.processed += 1;
      if (result.status === "SETTLED") {
        summary.settled += 1;
      } else if (result.status === "UNRESOLVED" || result.status === "EXHAUSTED") {
        summary.unresolved += 1;
      } else {
        summary.skipped += 1;
      }
    }
    return summary;
  }

  async reconcilePayment(
    paymentId: mongoose.Types.ObjectId,
  ): Promise<PaymentReconciliationResult> {
    const attemptAt = this.now();
    const leaseExpiresAt = new Date(
      attemptAt.getTime() + this.config.leaseMs,
    );
    const claimed = (await Payment.findOneAndUpdate(
      {
        _id: paymentId,
        paymentStatus: { $in: ["INITIATED", "PENDING"] },
        $and: [
          {
            $or: [
              { nextReconciliationAt: { $exists: false } },
              { nextReconciliationAt: null },
              { nextReconciliationAt: { $lte: attemptAt } },
            ],
          },
          {
            $or: [
              { reconciliationStatus: { $exists: false } },
              {
                reconciliationStatus: {
                  $in: ["NOT_STARTED", "UNRESOLVED", "IN_PROGRESS"],
                },
              },
            ],
          },
          {
            $or: [
              { reconciliationAttempts: { $exists: false } },
              { reconciliationAttempts: { $lt: this.config.maxAttempts } },
            ],
          },
        ],
      },
      {
        $set: {
          reconciliationStatus: "IN_PROGRESS",
          lastReconciliationAt: attemptAt,
          nextReconciliationAt: leaseExpiresAt,
        },
        $inc: { reconciliationAttempts: 1 },
      },
      { new: true },
    ).lean()) as unknown as ReconciliationPaymentRecord | null;

    if (!claimed) {
      return {
        status: "SKIPPED",
        reason: "Payment is not due or is already being reconciled",
      };
    }
    const payment = claimed;
    const attempts =
      typeof payment.reconciliationAttempts === "number" &&
      Number.isFinite(payment.reconciliationAttempts)
        ? Math.max(1, payment.reconciliationAttempts)
        : 1;

    try {
      const identityIssue = this.validatePaymentIdentity(payment);
      if (identityIssue) {
        return await this.recordUnresolved(
          payment,
          attempts,
          identityIssue,
          attemptAt,
        );
      }

      const booking = (await Booking.findById(payment.bookingId).lean()) as
        | ReconciliationBookingRecord
        | null;
      const eligibility = bookingEligibilityForReconciliation(payment, booking);
      if (!eligibility.ok) {
        return await this.recordUnresolved(
          payment,
          attempts,
          eligibility.reason,
          attemptAt,
        );
      }

      const verification = await this.verifyWithGateway(payment);
      if (!verification.ok) {
        return await this.recordUnresolved(
          payment,
          attempts,
          verification.reason,
          attemptAt,
        );
      }

      try {
        const outcome = await settlePayment(
          payment._id,
          "SUCCESS",
          {
            validationStatus: verification.validationStatus,
            validationId: verification.valId,
            gatewayTransactionId: verification.gatewayTransactionId,
            processedAt: this.now(),
            reconciliation: {
              status: "RESOLVED",
              failureReason: "",
              lastAttemptAt: attemptAt,
              nextReconciliationAt: null,
            },
          },
          {
            allowedBookingPaymentStatuses: ["PENDING", "UNPAID", "FAILED"],
          },
        );
        return { status: "SETTLED", attempts, outcome };
      } catch (error) {
        if (error instanceof PaymentConflictError) {
          return await this.recordUnresolved(
            payment,
            attempts,
            error.message,
            attemptAt,
          );
        }
        return await this.recordUnresolved(
          payment,
          attempts,
          "Payment settlement could not be completed",
          attemptAt,
        );
      }
    } catch {
      try {
        return await this.recordUnresolved(
          payment,
          attempts,
          "Reconciliation could not be completed",
          attemptAt,
        );
      } catch {
        throw new Error("Payment reconciliation failed");
      }
    }
  }

  async repairSuccessfulPayment(
    paymentId: mongoose.Types.ObjectId,
  ): Promise<PaymentReconciliationResult> {
    const paymentRecord = (await Payment.findById(paymentId).lean()) as unknown as
      | ReconciliationPaymentRecord
      | null;
    if (!paymentRecord) {
      return { status: "SKIPPED", reason: "Payment record was not found" };
    }
    if (paymentRecord.paymentStatus !== "SUCCESS") {
      return {
        status: "SKIPPED",
        reason: "Only successful payments can use repair reconciliation",
      };
    }
    const identityIssue = this.validatePaymentIdentity(paymentRecord);
    if (identityIssue) {
      return { status: "SKIPPED", reason: identityIssue };
    }
    const booking = (await Booking.findById(paymentRecord.bookingId).lean()) as
      | ReconciliationBookingRecord
      | null;
    const eligibility = bookingEligibilityForReconciliation(
      paymentRecord,
      booking,
      { allowPaidBooking: true },
    );
    if (!eligibility.ok) {
      return { status: "SKIPPED", reason: eligibility.reason };
    }
    const assessment = assessSuccessfulPaymentRepair(
      paymentRecord,
      booking as ReconciliationBookingRecord,
    );
    if (!assessment.needsRepair) {
      return {
        status: "SKIPPED",
        reason: "Payment is already successfully reconciled",
      };
    }
    const previousAttempts =
      typeof paymentRecord.reconciliationAttempts === "number" &&
      Number.isFinite(paymentRecord.reconciliationAttempts)
        ? Math.max(0, paymentRecord.reconciliationAttempts)
        : 0;
    if (previousAttempts >= this.config.maxAttempts) {
      return {
        status: "SKIPPED",
        reason: "Payment reconciliation retry limit has been reached",
      };
    }

    const attemptAt = this.now();
    const leaseExpiresAt = new Date(
      attemptAt.getTime() + this.config.leaseMs,
    );
    const claimed = (await Payment.findOneAndUpdate(
      {
        _id: paymentId,
        paymentStatus: "SUCCESS",
        $or: [
          { nextReconciliationAt: { $exists: false } },
          { nextReconciliationAt: null },
          { nextReconciliationAt: { $lte: attemptAt } },
        ],
      },
      {
        $set: {
          reconciliationStatus: "IN_PROGRESS",
          lastReconciliationAt: attemptAt,
          nextReconciliationAt: leaseExpiresAt,
        },
        $inc: { reconciliationAttempts: 1 },
      },
      { new: true },
    ).lean()) as unknown as ReconciliationPaymentRecord | null;

    if (!claimed) {
      return {
        status: "SKIPPED",
        reason: "Payment is not available for repair reconciliation",
      };
    }
    const attempts =
      typeof claimed.reconciliationAttempts === "number" &&
      Number.isFinite(claimed.reconciliationAttempts)
        ? Math.max(1, claimed.reconciliationAttempts)
        : 1;

    try {
      const verification = await this.verifyWithGateway(claimed);
      if (!verification.ok) {
        return await this.recordUnresolved(
          claimed,
          attempts,
          verification.reason,
          attemptAt,
        );
      }

      try {
        const outcome = await settlePayment(
          claimed._id,
          "SUCCESS",
          {
            validationStatus: verification.validationStatus,
            validationId: verification.valId,
            gatewayTransactionId: verification.gatewayTransactionId,
            processedAt: this.now(),
            reconciliation: {
              status: "RESOLVED",
              failureReason: "",
              lastAttemptAt: attemptAt,
              nextReconciliationAt: null,
            },
          },
          {
            allowedBookingPaymentStatuses: [
              "PENDING",
              "UNPAID",
              "FAILED",
              "PAID",
            ],
            repairSuccessfulSettlement: true,
          },
        );
        return { status: "SETTLED", attempts, outcome, repaired: true };
      } catch (error) {
        if (error instanceof PaymentConflictError) {
          return await this.recordUnresolved(
            claimed,
            attempts,
            error.message,
            attemptAt,
          );
        }
        return await this.recordUnresolved(
          claimed,
          attempts,
          "Payment settlement could not be completed",
          attemptAt,
        );
      }
    } catch {
      try {
        return await this.recordUnresolved(
          claimed,
          attempts,
          "Reconciliation could not be completed",
          attemptAt,
        );
      } catch {
        throw new Error("Payment reconciliation repair failed");
      }
    }
  }

  private validatePaymentIdentity(
    payment: ReconciliationPaymentRecord,
  ): string | undefined {
    if (payment.provider && payment.provider !== "SSLCOMMERZ") {
      return "Payment provider is not supported";
    }
    const transactionId = normalizedText(payment.transactionId);
    if (
      !transactionId ||
      transactionId !== payment.transactionId ||
      !isValidGatewayToken(transactionId)
    ) {
      return "Payment transaction ID is invalid";
    }
    if (!Number.isFinite(payment.amount) || payment.amount <= 0) {
      return "Payment amount is invalid";
    }
    if (payment.currency !== "BDT") {
      return "Payment currency is not supported";
    }
    return undefined;
  }

  private async verifyWithGateway(
    payment: ReconciliationPaymentRecord,
  ): Promise<GatewayVerificationResult> {
    const storedValId = normalizedText(payment.gatewayValidationId);
    if (storedValId && isValidGatewayToken(storedValId)) {
      const validation = await this.callValidation(storedValId);
      if (!validation.ok) return validation;
      const check = verifyGatewayValidation(
        payment,
        this.settings,
        validation.value,
        storedValId,
      );
      if (!check.ok) return check;
      return {
        ok: true,
        validationStatus: check.validationStatus,
        valId: storedValId,
        gatewayTransactionId: normalizedText(validation.value.bank_tran_id),
      };
    }

    const query = await this.callTransactionQuery(payment.transactionId);
    if (!query.ok) return query;
    const elements = query.value.element ?? [];
    const declaredCount = parseTransactionCount(
      query.value.no_of_trans_found,
    );
    if (elements.length === 0 || declaredCount === 0) {
      return {
        ok: false,
        reason: "Gateway has no record of this transaction yet",
      };
    }
    if (elements.length > 1 || (declaredCount !== undefined && declaredCount > 1)) {
      return {
        ok: false,
        reason: "Gateway returned multiple transactions for this transaction ID",
      };
    }
    const element = elements[0];
    if (!element) {
      return {
        ok: false,
        reason: "Gateway transaction response was incomplete",
      };
    }
    if (normalizedText(element.tran_id) !== payment.transactionId) {
      return { ok: false, reason: "Gateway transaction ID did not match" };
    }
    const valId = normalizedText(element.val_id);
    if (!valId) {
      return {
        ok: false,
        reason: "Gateway transaction response was incomplete",
      };
    }
    if (!isValidGatewayToken(valId)) {
      return { ok: false, reason: "Gateway returned an invalid validation ID" };
    }
    const queryCheck = verifyGatewayQueryElement(
      payment,
      this.settings,
      element,
      valId,
    );
    if (!queryCheck.ok) return queryCheck;

    const validation = await this.callValidation(valId);
    if (!validation.ok) return validation;
    const check = verifyGatewayValidation(
      payment,
      this.settings,
      validation.value,
      valId,
    );
    if (!check.ok) return check;
    return {
      ok: true,
      validationStatus: check.validationStatus,
      valId,
      gatewayTransactionId: normalizedText(
        validation.value.bank_tran_id ?? element.bank_tran_id,
      ),
    };
  }

  private async callValidation(
    valId: string,
  ): Promise<
    | { ok: true; value: GatewayValidationResult }
    | { ok: false; reason: string }
  > {
    try {
      const value = await this.client.validateTransaction(valId);
      return { ok: true, value };
    } catch (error) {
      return {
        ok: false,
        reason:
          error instanceof SSLCommerzError
            ? error.message
            : "SSLCommerz validation is temporarily unavailable",
      };
    }
  }

  private async callTransactionQuery(
    transactionId: string,
  ): Promise<
    | { ok: true; value: GatewayTransactionQueryResult }
    | { ok: false; reason: string }
  > {
    try {
      const value =
        await this.client.queryTransactionByTransactionId(transactionId);
      return { ok: true, value };
    } catch (error) {
      return {
        ok: false,
        reason:
          error instanceof SSLCommerzError
            ? error.message
            : "SSLCommerz transaction query is temporarily unavailable",
      };
    }
  }

  private async recordUnresolved(
    payment: ReconciliationPaymentRecord,
    attempts: number,
    reason: string,
    attemptAt: Date,
  ): Promise<
    | Extract<PaymentReconciliationResult, { status: "UNRESOLVED" }>
    | Extract<PaymentReconciliationResult, { status: "EXHAUSTED" }>
  > {
    const failureReason = safeFailureReason(reason);
    const canRetry = attempts < this.config.maxAttempts;
    const nextReconciliationAt = canRetry
      ? new Date(
          attemptAt.getTime() +
            calculateRetryDelayMs(attempts, this.config),
        )
      : undefined;
    const update: Record<string, unknown> = {
      $set: {
        reconciliationStatus: canRetry ? "UNRESOLVED" : "EXHAUSTED",
        reconciliationFailureReason: failureReason,
        lastReconciliationAt: attemptAt,
        ...(nextReconciliationAt ? { nextReconciliationAt } : {}),
      },
    };
    if (!nextReconciliationAt) {
      update.$unset = { nextReconciliationAt: 1 };
    }
    await Payment.updateOne(
      {
        _id: payment._id,
        paymentStatus: payment.paymentStatus,
        reconciliationStatus: "IN_PROGRESS",
      },
      update,
    );
    if (!nextReconciliationAt) {
      return {
        status: "EXHAUSTED",
        reason: failureReason,
        attempts,
      };
    }
    return {
      status: "UNRESOLVED",
      reason: failureReason,
      attempts,
      nextReconciliationAt,
    };
  }
}

function parseTransactionCount(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.trunc(value));
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return undefined;
}
