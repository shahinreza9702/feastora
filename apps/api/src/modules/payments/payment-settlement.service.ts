import mongoose, { type ClientSession } from "mongoose";
import { Booking } from "../../models/booking.model.ts";
import { Notification } from "../../models/notification.model.ts";
import { Payment } from "../../models/payment.model.ts";
import {
  createNotifications,
  type NotificationInput,
} from "../notifications/notifications.service.ts";
import { logPaymentCallback } from "./payment-logger.ts";
import {
  bookingPaymentStatusForOutcome,
  paymentSettlementDecision,
} from "./payment-workflow.ts";

export class PaymentConflictError extends Error {}

export type PaymentOutcome = "SUCCESS" | "FAILED" | "CANCELLED";

export interface SettlementReconciliationInfo {
  status: "RESOLVED";
  failureReason?: string;
  lastAttemptAt?: Date;
  nextReconciliationAt?: Date | null;
}

export interface SettlementGatewayInfo {
  validationStatus: string;
  validationId?: string;
  gatewayTransactionId?: string;
  processedAt: Date;
  failureReason?: string;
  reconciliation?: SettlementReconciliationInfo;
}

export interface SettlementOptions {
  allowedBookingPaymentStatuses?: string[];
  repairSuccessfulSettlement?: boolean;
}

interface SettlementPaymentSnapshot {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  transactionId: string;
  amount: number;
  currency: string;
  paymentStatus: string;
  gatewayStatus?: string;
  gatewayValidationId?: string;
  gatewayTransactionId?: string;
  failureReason?: string;
  processedAt?: Date;
  completedAt?: Date;
  validatedAt?: Date;
  reconciliationStatus?: string;
  reconciliationFailureReason?: string;
  nextReconciliationAt?: Date;
}

interface SettlementBookingSnapshot {
  _id: mongoose.Types.ObjectId;
  bookingReference: string;
  customerId: mongoose.Types.ObjectId;
  managerId: mongoose.Types.ObjectId;
  status: string;
  currency: string;
  payment?: {
    status?: string;
    provider?: string;
    providerReference?: string;
    paymentId?: mongoose.Types.ObjectId;
    activePaymentId?: mongoose.Types.ObjectId;
    transactionId?: string;
    paidAt?: Date;
  };
}

export function isTransactionUnsupported(error: unknown): boolean {
  return (
    error instanceof Error &&
    /Transaction numbers are only allowed|replica set|mongos/i.test(error.message)
  );
}

export async function withMongoTransaction<T>(
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const session = await mongoose.startSession();
  let result: { value: T } | undefined;
  try {
    await session.withTransaction(async () => {
      result = { value: await work(session) };
    });
  } finally {
    await session.endSession();
  }
  if (result === undefined) {
    throw new Error("The MongoDB transaction did not return a result");
  }
  return result.value;
}

export function normalizeGatewayValue(value: unknown, maxLength = 100): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function isDateValue(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isVerifiedGatewayStatus(value: unknown): boolean {
  const status = normalizeGatewayValue(value).toUpperCase();
  return status === "VALID" || status === "VALIDATED";
}

function isGatewayToken(value: unknown): boolean {
  return /^[A-Za-z0-9._-]{1,100}$/.test(normalizeGatewayValue(value));
}

async function ensurePaymentNotifications(
  notifications: NotificationInput[],
  session: ClientSession,
): Promise<void> {
  const recipientIds = notifications.map(
    (notification) => new mongoose.Types.ObjectId(notification.recipientId),
  );
  const hrefs = notifications.map((notification) => notification.href);
  const existing = (await Notification.find({
    type: "PAYMENT",
    recipientId: { $in: recipientIds },
    href: { $in: hrefs },
  })
    .session(session)
    .select("recipientId href")
    .lean()) as Array<{
    recipientId?: mongoose.Types.ObjectId | string;
    href?: string;
  }>;
  const existingKeys = new Set(
    existing.map(
      (notification) =>
        `${String(notification.recipientId)}:${notification.href ?? ""}`,
    ),
  );
  const missing = notifications.filter(
    (notification) =>
      !existingKeys.has(
        `${new mongoose.Types.ObjectId(notification.recipientId).toString()}:${notification.href}`,
      ),
  );
  if (missing.length > 0) {
    await createNotifications(missing, session);
  }
}

export async function settlePayment(
  paymentId: mongoose.Types.ObjectId,
  outcome: PaymentOutcome,
  gateway: SettlementGatewayInfo,
  options: SettlementOptions = {},
): Promise<PaymentOutcome> {
  return withMongoTransaction(async (session) => {
    const payment = (await Payment.findById(paymentId)
      .session(session)
      .lean()) as unknown as SettlementPaymentSnapshot | null;
    if (!payment) throw new PaymentConflictError("Payment record not found");
    const decision = paymentSettlementDecision(payment.paymentStatus, outcome);
    const isRepair =
      options.repairSuccessfulSettlement === true &&
      outcome === "SUCCESS" &&
      payment.paymentStatus === "SUCCESS";
    if (decision === "IDEMPOTENT" && !isRepair) {
      logPaymentCallback(`settlement idempotent: payment already ${outcome}`, {
        paymentId: paymentId.toString(),
        currentStatus: payment.paymentStatus,
        outcome,
      });
      return outcome;
    }
    if (decision === "CONFLICT") {
      logPaymentCallback(`settlement conflict: payment not pending`, {
        paymentId: paymentId.toString(),
        currentStatus: payment.paymentStatus,
        outcome,
      });
      throw new PaymentConflictError("Payment has already reached a final state");
    }

    const bookingPaymentStatus = bookingPaymentStatusForOutcome(outcome);
    const paymentUpdate: Record<string, unknown> = {};
    const paymentUnset: Record<string, 1> = {};
    if (isRepair) {
      const processedAt = isDateValue(payment.processedAt)
        ? payment.processedAt
        : gateway.processedAt;
      const verifiedGatewayStatus = gateway.validationStatus
        .trim()
        .slice(0, 20);
      if (
        !isVerifiedGatewayStatus(payment.gatewayStatus) ||
        normalizeGatewayValue(payment.gatewayStatus) !== verifiedGatewayStatus
      ) {
        paymentUpdate.gatewayStatus = verifiedGatewayStatus;
      }
      const verifiedValidationId = normalizeGatewayValue(gateway.validationId);
      if (
        !isGatewayToken(payment.gatewayValidationId) ||
        normalizeGatewayValue(payment.gatewayValidationId) !==
          verifiedValidationId
      ) {
        paymentUpdate.gatewayValidationId = verifiedValidationId;
      }
      const gatewayTransactionId = normalizeGatewayValue(
        gateway.gatewayTransactionId,
      );
      if (
        gatewayTransactionId &&
        normalizeGatewayValue(payment.gatewayTransactionId) !==
          gatewayTransactionId
      ) {
        paymentUpdate.gatewayTransactionId = gatewayTransactionId;
      }
      if (!isDateValue(payment.processedAt)) {
        paymentUpdate.processedAt = gateway.processedAt;
      }
      if (!isDateValue(payment.completedAt)) {
        paymentUpdate.completedAt = processedAt;
      }
      if (!isDateValue(payment.validatedAt) && gateway.validationId) {
        paymentUpdate.validatedAt = processedAt;
      }
      if (normalizeGatewayValue(payment.failureReason)) {
        paymentUpdate.failureReason = "";
      }
      if (gateway.reconciliation) {
        if (payment.reconciliationStatus !== "RESOLVED") {
          paymentUpdate.reconciliationStatus = gateway.reconciliation.status;
        }
        if (payment.reconciliationFailureReason !== "") {
          paymentUpdate.reconciliationFailureReason =
            gateway.reconciliation.failureReason ?? "";
        }
        paymentUpdate.lastReconciliationAt =
          gateway.reconciliation.lastAttemptAt ?? gateway.processedAt;
        if (gateway.reconciliation.nextReconciliationAt) {
          paymentUpdate.nextReconciliationAt =
            gateway.reconciliation.nextReconciliationAt;
        } else {
          paymentUnset.nextReconciliationAt = 1;
        }
      } else if (
        payment.reconciliationStatus === "IN_PROGRESS" ||
        payment.reconciliationStatus === "UNRESOLVED" ||
        payment.reconciliationStatus === "EXHAUSTED"
      ) {
        paymentUpdate.reconciliationStatus = "RESOLVED";
        paymentUpdate.reconciliationFailureReason = "";
        paymentUnset.nextReconciliationAt = 1;
      }
    } else {
      paymentUpdate.paymentStatus = outcome;
      paymentUpdate.gatewayStatus = gateway.validationStatus.slice(0, 20);
      paymentUpdate.gatewayValidationId = normalizeGatewayValue(
        gateway.validationId,
      );
      paymentUpdate.gatewayTransactionId = normalizeGatewayValue(
        gateway.gatewayTransactionId,
      );
      paymentUpdate.processedAt = gateway.processedAt;
      paymentUpdate.completedAt = gateway.processedAt;
      paymentUpdate.failureReason =
        outcome === "SUCCESS" ? "" : gateway.failureReason ?? "";
      if (gateway.validationId) {
        paymentUpdate.validatedAt = gateway.processedAt;
      }
      if (gateway.reconciliation) {
        paymentUpdate.reconciliationStatus = gateway.reconciliation.status;
        paymentUpdate.reconciliationFailureReason =
          gateway.reconciliation.failureReason ?? "";
        paymentUpdate.lastReconciliationAt =
          gateway.reconciliation.lastAttemptAt ?? gateway.processedAt;
        if (gateway.reconciliation.nextReconciliationAt) {
          paymentUpdate.nextReconciliationAt =
            gateway.reconciliation.nextReconciliationAt;
        } else {
          paymentUnset.nextReconciliationAt = 1;
        }
      } else if (
        payment.reconciliationStatus === "IN_PROGRESS" ||
        payment.reconciliationStatus === "UNRESOLVED" ||
        payment.reconciliationStatus === "EXHAUSTED"
      ) {
        paymentUpdate.reconciliationStatus = "RESOLVED";
        paymentUpdate.reconciliationFailureReason = "";
        paymentUnset.nextReconciliationAt = 1;
      }
    }

    const bookingUpdate: Record<string, unknown> = {
      "payment.status": bookingPaymentStatus,
      "payment.provider": "SSLCOMMERZ",
      "payment.providerReference": payment.transactionId,
      "payment.paymentId": payment._id,
      "payment.activePaymentId": payment._id,
      "payment.transactionId": payment.transactionId,
    };
    if (outcome === "SUCCESS") {
      bookingUpdate["payment.paidAt"] = gateway.processedAt;
    }

    const allowedBookingPaymentStatuses =
      options.allowedBookingPaymentStatuses ?? ["PENDING"];
    const bookingFilter = {
      _id: payment.bookingId,
      customerId: payment.customerId,
      status: "COMPLETED",
      currency: payment.currency,
      "payment.status": { $in: allowedBookingPaymentStatuses },
      "payment.activePaymentId": payment._id,
      "payment.transactionId": payment.transactionId,
    };
    let booking: SettlementBookingSnapshot | null;
    if (isRepair) {
      const existingBooking = (await Booking.findById(payment.bookingId)
        .session(session)
        .lean()) as unknown as SettlementBookingSnapshot | null;
      if (
        !existingBooking ||
        String(existingBooking._id) !== String(payment.bookingId) ||
        String(existingBooking.customerId) !== String(payment.customerId) ||
        existingBooking.status !== "COMPLETED" ||
        existingBooking.currency !== payment.currency
      ) {
        throw new PaymentConflictError(
          "The booking is no longer available for this payment",
        );
      }
      const existingPayment = existingBooking.payment;
      if (
        !existingPayment ||
        !existingPayment.status ||
        !allowedBookingPaymentStatuses.includes(existingPayment.status) ||
        String(existingPayment.activePaymentId ?? "") !== String(payment._id) ||
        (existingPayment.paymentId &&
          String(existingPayment.paymentId) !== String(payment._id)) ||
        existingPayment.transactionId !== payment.transactionId
      ) {
        throw new PaymentConflictError(
          "The booking is no longer available for this payment",
        );
      }
      const bookingNeedsUpdate =
        existingPayment.status !== bookingPaymentStatus ||
        existingPayment.provider !== "SSLCOMMERZ" ||
        existingPayment.providerReference !== payment.transactionId ||
        String(existingPayment.paymentId ?? "") !== String(payment._id) ||
        String(existingPayment.activePaymentId ?? "") !==
          String(payment._id) ||
        existingPayment.transactionId !== payment.transactionId ||
        (outcome === "SUCCESS" && !isDateValue(existingPayment.paidAt));
      if (bookingNeedsUpdate) {
        if (outcome === "SUCCESS") {
          bookingUpdate["payment.paidAt"] = isDateValue(existingPayment.paidAt)
            ? existingPayment.paidAt
            : gateway.processedAt;
        }
        booking = (await Booking.findOneAndUpdate(
          bookingFilter,
          {
            $set: bookingUpdate,
            ...(outcome === "SUCCESS" ? {} : { $unset: { "payment.paidAt": 1 } }),
          },
          { session, new: true, runValidators: true },
        )) as unknown as SettlementBookingSnapshot | null;
        if (!booking) {
          logPaymentCallback(`settlement: booking not available for payment`, {
            paymentId: paymentId.toString(),
            bookingId: payment.bookingId.toString(),
            outcome,
          });
          throw new PaymentConflictError(
            "The booking is no longer available for this payment",
          );
        }
        logPaymentCallback(`settlement: booking updated`, {
          paymentId: paymentId.toString(),
          bookingId: payment.bookingId.toString(),
          outcome,
        });
      } else {
        booking = existingBooking;
      }
    } else {
      booking = (await Booking.findOneAndUpdate(
        bookingFilter,
        {
          $set: bookingUpdate,
          ...(outcome === "SUCCESS" ? {} : { $unset: { "payment.paidAt": 1 } }),
        },
        { session, new: true, runValidators: true },
      )) as unknown as SettlementBookingSnapshot | null;
      if (!booking) {
        logPaymentCallback(`settlement: booking not available for payment`, {
          paymentId: paymentId.toString(),
          bookingId: payment.bookingId.toString(),
          outcome,
        });
        throw new PaymentConflictError(
          "The booking is no longer available for this payment",
        );
      }
      logPaymentCallback(`settlement: booking updated`, {
        paymentId: paymentId.toString(),
        bookingId: payment.bookingId.toString(),
        outcome,
      });
    }

    if (isRepair) {
      const hasPaymentUpdate =
        Object.keys(paymentUpdate).length > 0 ||
        Object.keys(paymentUnset).length > 0;
      if (hasPaymentUpdate) {
        const paymentUpdateDocument: Record<string, unknown> = {
          $set: paymentUpdate,
        };
        if (Object.keys(paymentUnset).length > 0) {
          paymentUpdateDocument.$unset = paymentUnset;
        }
        const updatedPayment = await Payment.findOneAndUpdate(
          {
            _id: payment._id,
            paymentStatus: "SUCCESS",
          },
          paymentUpdateDocument,
          { session, new: true, runValidators: true },
        );
        if (!updatedPayment) {
          logPaymentCallback(
            `settlement: payment status changed during settlement`,
            {
              paymentId: paymentId.toString(),
              outcome,
            },
          );
          throw new PaymentConflictError(
            "Payment status changed during settlement",
          );
        }
        logPaymentCallback(`settlement: payment document updated`, {
          paymentId: paymentId.toString(),
          outcome,
        });
      } else {
        logPaymentCallback(
          `settlement idempotent: payment already reconciled`,
          {
            paymentId: paymentId.toString(),
            outcome,
          },
        );
      }
    } else {
      const paymentUpdateDocument: Record<string, unknown> = {
        $set: paymentUpdate,
      };
      if (Object.keys(paymentUnset).length > 0) {
        paymentUpdateDocument.$unset = paymentUnset;
      }
      const updatedPayment = await Payment.findOneAndUpdate(
        {
          _id: payment._id,
          paymentStatus: { $in: ["INITIATED", "PENDING"] },
        },
        paymentUpdateDocument,
        { session, new: true, runValidators: true },
      );
      if (!updatedPayment) {
        logPaymentCallback(
          `settlement: payment status changed during settlement`,
          {
            paymentId: paymentId.toString(),
            outcome,
          },
        );
        throw new PaymentConflictError(
          "Payment status changed during settlement",
        );
      }
      logPaymentCallback(`settlement: payment document updated`, {
        paymentId: paymentId.toString(),
        outcome,
      });
    }

    if (outcome === "SUCCESS") {
      const notifications: NotificationInput[] = [
        {
          recipientId: booking.customerId,
          type: "PAYMENT",
          title: "Payment confirmed",
          message: `Payment for booking ${booking.bookingReference} has been confirmed.`,
          href: `/dashboard/customer/bookings/${booking._id}`,
        },
        {
          recipientId: booking.managerId,
          type: "PAYMENT",
          title: "Booking payment received",
          message: `Payment for booking ${booking.bookingReference} has been confirmed.`,
          href: `/dashboard/manager/bookings/${booking._id}`,
        },
      ];
      if (isRepair) {
        await ensurePaymentNotifications(notifications, session);
      } else {
        await createNotifications(notifications, session);
      }
    }
    return outcome;
  });
}
