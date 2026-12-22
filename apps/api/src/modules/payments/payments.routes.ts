import { randomBytes } from "node:crypto";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import mongoose from "mongoose";
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  getAuthDatabase,
  type AuthUserRecord,
} from "../../auth/auth.ts";
import {
  authenticate,
  requireRole,
} from "../../auth/auth.middleware.ts";
import { Booking } from "../../models/booking.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { logPaymentCallback } from "./payment-logger.ts";
import {
  isTransactionUnsupported,
  normalizeGatewayValue,
  PaymentConflictError,
  settlePayment,
  withMongoTransaction,
} from "./payment-settlement.service.ts";
import {
  canAccessPayment,
  gatewayCallbackSchema,
  initiatePaymentSchema,
  isPaymentEligible,
  matchesGatewayValidation,
  paymentListQuerySchema,
  type GatewayValidationResult,
} from "./payment-workflow.ts";
import {
  hasValidCallbackSignature,
  loadSSLCommerzSettings,
  SSLCommerzClient,
  SSLCommerzError,
  type GatewayCallback,
  type SSLCommerzSettings,
} from "./sslcommerz.service.ts";

export const paymentsRouter = Router();

function sendValidationError(
  res: Response,
  error: z.ZodError,
  message: string,
): void {
  res.status(400).json({
    success: false,
    message,
    errors: error.issues.map(({ path, message: issueMessage }) => ({
      field: path.join("."),
      message: issueMessage,
    })),
  });
}

function parseId(value: string | string[] | undefined): mongoose.Types.ObjectId | undefined {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value)) {
    return undefined;
  }
  return new mongoose.Types.ObjectId(value);
}

function configuredGateway(
  res: Response,
): { settings: SSLCommerzSettings; client: SSLCommerzClient } | undefined {
  let settings: SSLCommerzSettings | undefined;
  try {
    settings = loadSSLCommerzSettings();
  } catch {
    res.status(503).json({
      success: false,
      message: "Online payments are unavailable because gateway configuration is invalid",
    });
    return undefined;
  }
  if (!settings) {
    res.status(503).json({
      success: false,
      message:
        "Online payments are not configured. Contact the administrator to enable SSLCommerz.",
    });
    return undefined;
  }
  return { settings, client: new SSLCommerzClient(settings) };
}

function respondForTransactionError(res: Response, error: unknown): boolean {
  if (!isTransactionUnsupported(error)) return false;
  res.status(503).json({
    success: false,
    message:
      "Payments require MongoDB transactions. Configure MongoDB as a replica set and retry.",
  });
  return true;
}

function paymentReturnURL(
  settings: SSLCommerzSettings,
  paymentId: mongoose.Types.ObjectId | string,
  result: "success" | "failed" | "cancelled" | "processing",
): string {
  const url = new URL(
    `/dashboard/customer/payments/${paymentId.toString()}`,
    settings.webOrigin,
  );
  url.searchParams.set("return", result);
  return url.toString();
}

function redirectToPayment(
  res: Response,
  settings: SSLCommerzSettings,
  paymentId: mongoose.Types.ObjectId | string,
  result: "success" | "failed" | "cancelled" | "processing",
): void {
  res.redirect(303, paymentReturnURL(settings, paymentId, result));
}

function signatureIsAcceptable(
  payload: GatewayCallback,
  settings: SSLCommerzSettings,
  required: boolean,
): boolean {
  const hasSignature =
    payload.verify_key !== undefined || payload.verify_sign !== undefined;
  if (!hasSignature && !required) return true;
  if (!hasValidCallbackSignature(payload, settings.storePassword)) return false;
  if (!required) return true;
  const keys = payload.verify_key?.split(",") ?? [];
  return keys.includes("tran_id") && keys.includes("status");
}

function paymentIdentityMatches(
  payment: { transactionId: string },
  callback: GatewayCallback,
  settings: SSLCommerzSettings,
  validation: GatewayValidationResult,
): boolean {
  return (
    Boolean(callback.val_id) &&
    callback.tran_id === payment.transactionId &&
    validation.val_id === callback.val_id &&
    validation.tran_id === payment.transactionId &&
    (!validation.store_id || validation.store_id === settings.storeId)
  );
}

async function handleValidatedCallback(
  req: Request,
  res: Response,
  callbackKind: "success" | "ipn",
): Promise<void> {
  logPaymentCallback(`${callbackKind} callback received`, {
    method: req.method,
    path: req.path,
    hasTranId: Boolean((req.body as Record<string, unknown>)?.tran_id),
    hasStatus: Boolean((req.body as Record<string, unknown>)?.status),
    hasValId: Boolean((req.body as Record<string, unknown>)?.val_id),
    hasAmount: Boolean((req.body as Record<string, unknown>)?.amount),
    hasCurrency: Boolean((req.body as Record<string, unknown>)?.currency),
  });
  const gateway = configuredGateway(res);
  if (!gateway) return;
  const parsed = gatewayCallbackSchema.safeParse(req.body);
  if (!parsed.success) {
    logPaymentCallback(`${callbackKind} callback rejected: invalid body`, {
      method: req.method,
      path: req.path,
    });
    sendValidationError(res, parsed.error, "Invalid SSLCommerz callback");
    return;
  }
  const callback = parsed.data;
  logPaymentCallback(`${callbackKind} callback looking up payment`, {
    transactionId: callback.tran_id,
    status: callback.status,
  });
  const payment = await Payment.findOne({ transactionId: callback.tran_id }).lean();
  if (!payment) {
    logPaymentCallback(`${callbackKind} callback: payment not found`, {
      transactionId: callback.tran_id,
    });
    res.status(404).json({ success: false, message: "Payment not found" });
    return;
  }
  logPaymentCallback(`${callbackKind} callback: payment found`, {
    transactionId: callback.tran_id,
    paymentStatus: payment.paymentStatus,
    bookingId: payment.bookingId,
  });

  const browserReturn = (result: "success" | "failed" | "cancelled" | "processing") => {
    if (callbackKind === "success") {
      redirectToPayment(res, gateway.settings, payment._id, result);
    } else {
      res.status(200).send("OK");
    }
  };

  if (
    !signatureIsAcceptable(
      callback,
      gateway.settings,
      callbackKind === "ipn" &&
        ["FAILED", "CANCELLED"].includes(callback.status.toUpperCase()),
    )
  ) {
    if (callbackKind === "success") {
      browserReturn("processing");
      return;
    }
    res.status(400).json({ success: false, message: "Invalid callback signature" });
    return;
  }

  const callbackStatus = callback.status.toUpperCase();
  if (callbackKind === "ipn" && ["FAILED", "CANCELLED"].includes(callbackStatus)) {
    const outcome = callbackStatus as "FAILED" | "CANCELLED";
    const settled = await settlePayment(payment._id, outcome, {
      validationStatus: callbackStatus,
      processedAt: new Date(),
      failureReason:
        outcome === "FAILED" ? "SSLCommerz reported payment failure" : "",
    });
    browserReturn(
      settled === "FAILED"
        ? "failed"
        : settled === "CANCELLED"
          ? "cancelled"
          : "processing",
    );
    return;
  }

  if (
    callbackKind === "success" &&
    !["VALID", "VALIDATED", "SUCCESS"].includes(callbackStatus)
  ) {
    browserReturn("processing");
    return;
  }
  if (
    callbackKind === "ipn" &&
    !["VALID", "VALIDATED", "SUCCESS"].includes(callbackStatus)
  ) {
    res.status(400).json({ success: false, message: "Unsupported callback status" });
    return;
  }
  if (!callback.val_id) {
    if (callbackKind === "ipn") {
      res.status(503).json({ success: false, message: "Missing validation ID in callback" });
      return;
    }
    browserReturn("processing");
    return;
  }

  let validation: GatewayValidationResult;
  try {
    logPaymentCallback(`${callbackKind} callback: calling SSLCommerz validation API`, {
      transactionId: callback.tran_id,
      valId: callback.val_id,
    });
    validation = await gateway.client.validateTransaction(callback.val_id);
    logPaymentCallback(`${callbackKind} callback: validation API response received`, {
      transactionId: callback.tran_id,
      validationStatus: validation.status,
      validationValId: validation.val_id,
      validationTranId: validation.tran_id,
    });
  } catch (error) {
    logPaymentCallback(`${callbackKind} callback: validation API error`, {
      transactionId: callback.tran_id,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    if (callbackKind === "success" && error instanceof SSLCommerzError) {
      browserReturn("processing");
      return;
    }
    throw error;
  }
  if (!paymentIdentityMatches(payment, callback, gateway.settings, validation)) {
    logPaymentCallback(`${callbackKind} callback: payment identity verification failed`, {
      transactionId: callback.tran_id,
    });
    if (callbackKind === "ipn") {
      res.status(503).json({ success: false, message: "Payment identity verification failed" });
      return;
    }
    browserReturn("processing");
    return;
  }
  logPaymentCallback(`${callbackKind} callback: payment identity verified`, {
    transactionId: callback.tran_id,
  });

  const validationStatus = normalizeGatewayValue(validation.status, 20).toUpperCase();
  const validatedAt = new Date();
  logPaymentCallback(`${callbackKind} callback: validation status resolved`, {
    transactionId: callback.tran_id,
    validationStatus,
  });
  if (validationStatus !== "VALID" && validationStatus !== "VALIDATED") {
    if (validationStatus === "FAILED") {
      const settled = await settlePayment(payment._id, "FAILED", {
        validationStatus,
        validationId: validation.val_id,
        gatewayTransactionId: validation.bank_tran_id,
        processedAt: validatedAt,
        failureReason: "SSLCommerz reported payment failure",
      });
      browserReturn(settled === "FAILED" ? "failed" : "processing");
      return;
    }
    if (callbackKind === "ipn") {
      res.status(503).json({ success: false, message: "Payment validation status unknown" });
      return;
    }
    browserReturn("processing");
    return;
  }
  const expected = {
    transactionId: payment.transactionId,
    amount: payment.amount,
    currency: payment.currency,
    storeId: gateway.settings.storeId,
  };
  if (!matchesGatewayValidation(expected, callback, validation)) {
    logPaymentCallback(`${callbackKind} callback: gateway validation mismatch`, {
      transactionId: callback.tran_id,
      expectedAmount: payment.amount,
      expectedCurrency: payment.currency,
    });
    const settled = await settlePayment(payment._id, "FAILED", {
      validationStatus,
      validationId: validation.val_id,
      gatewayTransactionId: validation.bank_tran_id,
      processedAt: validatedAt,
      failureReason: "Verified transaction amount or currency did not match",
    });
    browserReturn(settled === "FAILED" ? "failed" : "processing");
    return;
  }

  const settled = await settlePayment(payment._id, "SUCCESS", {
    validationStatus,
    validationId: validation.val_id,
    gatewayTransactionId: validation.bank_tran_id,
    processedAt: validatedAt,
  });
  logPaymentCallback(`${callbackKind} callback: payment settled`, {
    transactionId: callback.tran_id,
    outcome: settled,
  });
  browserReturn(settled === "SUCCESS" ? "success" : "processing");
}

async function handleTerminalCallback(
  req: Request,
  res: Response,
  outcome: "FAILED" | "CANCELLED",
): Promise<void> {
  logPaymentCallback(`${outcome} callback received`, {
    method: req.method,
    path: req.path,
    hasTranId: Boolean((req.body as Record<string, unknown>)?.tran_id),
    hasStatus: Boolean((req.body as Record<string, unknown>)?.status),
  });
  const gateway = configuredGateway(res);
  if (!gateway) return;
  const parsed = gatewayCallbackSchema.safeParse(req.body);
  if (!parsed.success) {
    logPaymentCallback(`${outcome} callback rejected: invalid body`, {
      method: req.method,
      path: req.path,
    });
    sendValidationError(res, parsed.error, "Invalid SSLCommerz callback");
    return;
  }
  const callback = parsed.data;
  logPaymentCallback(`${outcome} callback looking up payment`, {
    transactionId: callback.tran_id,
    status: callback.status,
  });
  const payment = await Payment.findOne({
    transactionId: callback.tran_id,
  }).lean();
  if (!payment) {
    logPaymentCallback(`${outcome} callback: payment not found`, {
      transactionId: callback.tran_id,
    });
    res.status(404).json({ success: false, message: "Payment not found" });
    return;
  }
  const expectedStatus = outcome;
  if (
    callback.status.toUpperCase() !== expectedStatus ||
    !signatureIsAcceptable(callback, gateway.settings, true)
  ) {
    redirectToPayment(res, gateway.settings, payment._id, "processing");
    return;
  }
  const settled = await settlePayment(payment._id, outcome, {
    validationStatus: expectedStatus,
    processedAt: new Date(),
    failureReason:
      outcome === "FAILED" ? "SSLCommerz reported payment failure" : "",
  });
  logPaymentCallback(`${outcome} callback: payment settled`, {
    transactionId: callback.tran_id,
    outcome: settled,
  });
  redirectToPayment(
    res,
    gateway.settings,
    payment._id,
    settled === "FAILED"
      ? "failed"
      : settled === "CANCELLED"
        ? "cancelled"
        : "processing",
  );
}

function buildPaymentFilter(
  query: z.infer<typeof paymentListQuerySchema>,
  customerId?: mongoose.Types.ObjectId,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (customerId) filter.customerId = customerId;
  if (query.status) filter.paymentStatus = query.status;
  if (query.from || query.to) {
    const createdAt: { $gte?: Date; $lt?: Date } = {};
    if (query.from) createdAt.$gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) {
      const exclusiveEnd = new Date(`${query.to}T00:00:00.000Z`);
      exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
      createdAt.$lt = exclusiveEnd;
    }
    filter.createdAt = createdAt;
  }
  if (query.search) {
    const search = new RegExp(
      query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    );
    filter.$or = [
      { transactionId: search },
      { gatewayTransactionId: search },
    ];
  }
  return filter;
}

async function getBookingSummaries(payments: Array<{ bookingId: mongoose.Types.ObjectId }>) {
  const bookingIds = [...new Set(payments.map((payment) => payment.bookingId.toString()))];
  const bookings = await Booking.find({
    _id: { $in: bookingIds.map((id) => new mongoose.Types.ObjectId(id)) },
  })
    .select("bookingReference event.title event.startsAt packageSnapshot managerId")
    .lean();
  return new Map(bookings.map((booking) => [booking._id.toString(), booking]));
}

function omitReconciliationMetadata(
  payment: Record<string, unknown>,
): Record<string, unknown> {
  const {
    reconciliationStatus: _reconciliationStatus,
    reconciliationAttempts: _reconciliationAttempts,
    lastReconciliationAt: _lastReconciliationAt,
    nextReconciliationAt: _nextReconciliationAt,
    reconciliationFailureReason: _reconciliationFailureReason,
    ...publicPayment
  } = payment;
  return publicPayment;
}

async function enrichAdminPayments(
  payments: Array<{
    bookingId: mongoose.Types.ObjectId;
    customerId: mongoose.Types.ObjectId;
    reconciliationStatus?: string;
    reconciliationAttempts?: number;
    lastReconciliationAt?: Date;
    reconciliationFailureReason?: string;
  }>,
): Promise<Array<Record<string, unknown>>> {
  if (payments.length === 0) return [];
  const bookingById = await getBookingSummaries(payments);
  const userIds = new Set<string>();
  for (const payment of payments) {
    userIds.add(payment.customerId.toString());
    const booking = bookingById.get(payment.bookingId.toString());
    if (booking) userIds.add(booking.managerId.toString());
  }
  const users = await getAuthDatabase()
    .collection<AuthUserRecord>("user")
    .find({ _id: { $in: [...userIds].map((id) => new ObjectId(id)) } })
    .project<{ _id: ObjectId; name?: string; email?: string; role?: string }>({
      name: 1,
      email: 1,
      role: 1,
    })
    .toArray();
  const userById = new Map(users.map((user) => [user._id.toString(), user]));
  return payments.map((payment) => {
    const booking = bookingById.get(payment.bookingId.toString());
    const customer = userById.get(payment.customerId.toString());
    const manager = booking
      ? userById.get(booking.managerId.toString())
      : undefined;
    const {
      nextReconciliationAt: _nextReconciliationAt,
      ...paymentData
    } = payment as Record<string, unknown>;
    return {
      ...paymentData,
      reconciliationStatus: payment.reconciliationStatus ?? "NOT_STARTED",
      reconciliationAttempts: payment.reconciliationAttempts ?? 0,
      lastReconciliationAt: payment.lastReconciliationAt ?? null,
      reconciliationFailureReason: payment.reconciliationFailureReason ?? "",
      booking: booking
        ? {
            _id: booking._id,
            bookingReference: booking.bookingReference,
            event: booking.event,
            packageSnapshot: booking.packageSnapshot,
          }
        : null,
      customer: customer
        ? { name: customer.name ?? "", email: customer.email ?? "" }
        : null,
      manager: manager
        ? { name: manager.name ?? "", email: manager.email ?? "" }
        : null,
    };
  });
}

export interface AdminPaymentsRouterDependencies {
  authenticate?: RequestHandler;
  requireAdmin?: RequestHandler;
}

export function createAdminPaymentsRouter(
  dependencies: AdminPaymentsRouterDependencies = {},
): Router {
  const authenticateMiddleware = dependencies.authenticate ?? authenticate;
  const requireAdmin = dependencies.requireAdmin ?? requireRole("ADMIN");
  const adminRouter = Router();

  adminRouter.get("/", authenticateMiddleware, requireAdmin, async (req, res, next) => {
    try {
      const parsed = paymentListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid payment list query");
        return;
      }
      const { page, pageSize, sort } = parsed.data;
      const filter = buildPaymentFilter(parsed.data);
      const [payments, total] = await Promise.all([
        Payment.find(filter)
          .sort({ createdAt: sort === "createdAsc" ? 1 : -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        Payment.countDocuments(filter),
      ]);
      const items = await enrichAdminPayments(payments);
      res.json({
        success: true,
        data: {
          items,
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  });

  adminRouter.get(
    "/:paymentId/reconciliation",
    authenticateMiddleware,
    requireAdmin,
    async (req, res, next) => {
      try {
        const id = parseId(req.params.paymentId);
        if (!id) {
          res.status(400).json({ success: false, message: "Invalid payment ID" });
          return;
        }
        const payment = await Payment.findById(id).lean();
        if (!payment) {
          res.status(404).json({ success: false, message: "Payment not found" });
          return;
        }
        res.json({
          success: true,
          data: {
            transactionId: payment.transactionId,
            paymentStatus: payment.paymentStatus,
            gatewayStatus: payment.gatewayStatus ?? "",
            reconciliationStatus: payment.reconciliationStatus ?? "NOT_STARTED",
            lastReconciliationAt: payment.lastReconciliationAt ?? null,
            reconciliationAttempts: payment.reconciliationAttempts ?? 0,
            reconciliationFailureReason:
              payment.reconciliationFailureReason ?? "",
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  adminRouter.get(
    "/:paymentId",
    authenticateMiddleware,
    requireAdmin,
    async (req, res, next) => {
      try {
        const id = parseId(req.params.paymentId);
        if (!id) {
          res.status(400).json({ success: false, message: "Invalid payment ID" });
          return;
        }
        const payment = await Payment.findById(id).lean();
        if (!payment) {
          res.status(404).json({ success: false, message: "Payment not found" });
          return;
        }
        const [item] = await enrichAdminPayments([payment]);
        res.json({ success: true, data: item });
      } catch (error) {
        next(error);
      }
    },
  );

  return adminRouter;
}

paymentsRouter.post("/callbacks/success", async (req, res, next) => {
  try {
    await handleValidatedCallback(req, res, "success");
  } catch (error) {
    if (respondForTransactionError(res, error)) return;
    if (error instanceof PaymentConflictError) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    if (error instanceof SSLCommerzError) {
      res.status(503).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

paymentsRouter.post("/callbacks/ipn", async (req, res, next) => {
  try {
    await handleValidatedCallback(req, res, "ipn");
  } catch (error) {
    if (respondForTransactionError(res, error)) return;
    if (error instanceof PaymentConflictError) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    if (error instanceof SSLCommerzError) {
      res.status(503).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

paymentsRouter.post("/callbacks/fail", async (req, res, next) => {
  try {
    await handleTerminalCallback(req, res, "FAILED");
  } catch (error) {
    if (respondForTransactionError(res, error)) return;
    if (error instanceof PaymentConflictError) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

paymentsRouter.post("/callbacks/cancel", async (req, res, next) => {
  try {
    await handleTerminalCallback(req, res, "CANCELLED");
  } catch (error) {
    if (respondForTransactionError(res, error)) return;
    if (error instanceof PaymentConflictError) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

paymentsRouter.post(
  "/initiate",
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    try {
      const parsed = initiatePaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid payment request");
        return;
      }
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ success: false, message: "Authentication is required" });
        return;
      }
      const gateway = configuredGateway(res);
      if (!gateway) return;
      await Payment.init();

      const bookingId = new mongoose.Types.ObjectId(parsed.data.bookingId);
      const customerId = new mongoose.Types.ObjectId(user.id);
      const booking = await Booking.findOne({
        _id: bookingId,
        customerId,
      }).lean();
      if (!booking) {
        res.status(404).json({ success: false, message: "Booking not found" });
        return;
      }
      if (!isPaymentEligible(booking)) {
        res.status(409).json({
          success: false,
          message:
            "Only completed, unpaid bookings between BDT 10 and BDT 500,000 can be paid online",
        });
        return;
      }
      if (
        !Number.isSafeInteger(Math.round(booking.totalAmount * 100)) ||
        booking.customerContact.phone.trim().length === 0
      ) {
        res.status(409).json({
          success: false,
          message: "The booking does not have valid payment details",
        });
        return;
      }

      const paymentId = new mongoose.Types.ObjectId();
      const transactionId = `CP${randomBytes(16).toString("hex").toUpperCase()}`;
      const initiatedAt = new Date();
      await withMongoTransaction(async (session) => {
        const updatedBooking = await Booking.findOneAndUpdate(
          {
            _id: bookingId,
            customerId,
            status: "COMPLETED",
            currency: "BDT",
            totalAmount: booking.totalAmount,
            "payment.status": { $in: ["UNPAID", "FAILED"] },
          },
          {
            $set: {
              "payment.status": "PENDING",
              "payment.provider": "SSLCOMMERZ",
              "payment.paymentId": paymentId,
              "payment.activePaymentId": paymentId,
              "payment.transactionId": transactionId,
              "payment.providerReference": transactionId,
              "payment.initiatedAt": initiatedAt,
            },
            $unset: { "payment.paidAt": 1 },
          },
          { session, new: true, runValidators: true },
        );
        if (!updatedBooking) {
          throw new PaymentConflictError(
            "The booking changed and is no longer eligible for payment",
          );
        }
        await Payment.create(
          [
            {
              _id: paymentId,
              bookingId,
              customerId,
              transactionId,
              amount: booking.totalAmount,
              currency: booking.currency,
              paymentStatus: "INITIATED",
              initiatedAt,
            },
          ],
          { session },
        );
      });

      let gatewaySession;
      try {
        gatewaySession = await gateway.client.initiateSession({
          amount: booking.totalAmount.toFixed(2),
          transactionId,
          customerName: booking.customerContact.name,
          customerEmail: booking.customerContact.email,
          customerPhone: booking.customerContact.phone,
          billingAddress: parsed.data.billingDetails.address,
          billingCity: parsed.data.billingDetails.city,
          billingPostcode: parsed.data.billingDetails.postcode,
          billingCountry: parsed.data.billingDetails.country,
          productName: booking.packageSnapshot.name,
        });
      } catch (error) {
        await settlePayment(paymentId, "FAILED", {
          validationStatus: "SESSION_FAILED",
          processedAt: new Date(),
          failureReason: "SSLCommerz could not start the checkout session",
        });
        if (error instanceof SSLCommerzError) {
          res.status(502).json({ success: false, message: error.message });
          return;
        }
        throw error;
      }

      await Payment.updateOne(
        { _id: paymentId, paymentStatus: "INITIATED" },
        { $set: { paymentStatus: "PENDING" } },
      );
      res.status(201).json({
        success: true,
        data: {
          paymentId: paymentId.toString(),
          transactionId,
          redirectUrl: gatewaySession.redirectUrl,
        },
      });
    } catch (error) {
      if (respondForTransactionError(res, error)) return;
      if (error instanceof PaymentConflictError) {
        res.status(409).json({ success: false, message: error.message });
        return;
      }
      if (error instanceof SSLCommerzError) {
        res.status(503).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  },
);

paymentsRouter.use("/admin", createAdminPaymentsRouter());

paymentsRouter.get(
  "/my",
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    try {
      const parsed = paymentListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid payment list query");
        return;
      }
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ success: false, message: "Authentication is required" });
        return;
      }
      const { page, pageSize, sort } = parsed.data;
      const filter = buildPaymentFilter(
        parsed.data,
        new mongoose.Types.ObjectId(user.id),
      );
      const [payments, total] = await Promise.all([
        Payment.find(filter)
          .sort({ createdAt: sort === "createdAsc" ? 1 : -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        Payment.countDocuments(filter),
      ]);
      const bookingById = await getBookingSummaries(payments);
      const items = payments.map((payment) => {
        const booking = bookingById.get(payment.bookingId.toString());
        return {
          ...omitReconciliationMetadata(
            payment as unknown as Record<string, unknown>,
          ),
          booking: booking
            ? {
                _id: booking._id,
                bookingReference: booking.bookingReference,
                event: booking.event,
                packageSnapshot: booking.packageSnapshot,
              }
            : null,
        };
      });
      res.json({
        success: true,
        data: {
          items,
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

paymentsRouter.get(
  "/manager",
  authenticate,
  requireRole("MANAGER"),
  async (req, res, next) => {
    try {
      const parsed = paymentListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid payment list query");
        return;
      }
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ success: false, message: "Authentication is required" });
        return;
      }
      const { page, pageSize, sort } = parsed.data;
      const managerId = new mongoose.Types.ObjectId(user.id);
      const [facet] = await Payment.aggregate<{
        items: Array<{
          _id: mongoose.Types.ObjectId;
          bookingId: mongoose.Types.ObjectId;
          customerId: mongoose.Types.ObjectId;
          transactionId: string;
          provider: "SSLCOMMERZ";
          amount: number;
          currency: "BDT";
          paymentStatus: string;
          gatewayStatus: string;
          gatewayTransactionId: string;
          failureReason: string;
          initiatedAt: Date;
          validatedAt?: Date;
          processedAt?: Date;
          completedAt?: Date;
          createdAt: Date;
          updatedAt: Date;
          booking: {
            _id: mongoose.Types.ObjectId;
            bookingReference: string;
            status: string;
            event: { title: string; startsAt: Date };
            packageSnapshot: { name: string };
            totalAmount: number;
            currency: "BDT";
            paymentStatus: string;
          };
        }>;
        pagination: Array<{ total: number }>;
      }>([
        { $match: buildPaymentFilter(parsed.data) },
        {
          $lookup: {
            from: Booking.collection.name,
            localField: "bookingId",
            foreignField: "_id",
            as: "booking",
          },
        },
        { $unwind: "$booking" },
        { $match: { "booking.managerId": managerId } },
        {
          $facet: {
            items: [
              { $sort: { createdAt: sort === "createdAsc" ? 1 : -1 } },
              { $skip: (page - 1) * pageSize },
              { $limit: pageSize },
              {
                $project: {
                  _id: 1,
                  bookingId: 1,
                  customerId: 1,
                  transactionId: 1,
                  provider: 1,
                  amount: 1,
                  currency: 1,
                  paymentStatus: 1,
                  gatewayStatus: 1,
                  gatewayTransactionId: 1,
                  failureReason: 1,
                  initiatedAt: 1,
                  validatedAt: 1,
                  processedAt: 1,
                  completedAt: 1,
                  createdAt: 1,
                  updatedAt: 1,
                  booking: {
                    _id: "$booking._id",
                    bookingReference: "$booking.bookingReference",
                    status: "$booking.status",
                    event: {
                      title: "$booking.event.title",
                      startsAt: "$booking.event.startsAt",
                    },
                    packageSnapshot: {
                      name: "$booking.packageSnapshot.name",
                    },
                    totalAmount: "$booking.totalAmount",
                    currency: "$booking.currency",
                    paymentStatus: "$booking.payment.status",
                  },
                },
              },
            ],
            pagination: [{ $count: "total" }],
          },
        },
      ]);
      const items = facet?.items ?? [];
      const customerIds = [
        ...new Set(items.map((item) => item.customerId.toString())),
      ];
      const customers =
        customerIds.length > 0
          ? await getAuthDatabase()
              .collection<AuthUserRecord>("user")
              .find({
                _id: { $in: customerIds.map((id) => new ObjectId(id)) },
              })
              .project<{ _id: ObjectId; name?: string; email?: string }>({
                name: 1,
                email: 1,
              })
              .toArray()
          : [];
      const customerById = new Map(
        customers.map((customer) => [customer._id.toString(), customer]),
      );
      const total = facet?.pagination[0]?.total ?? 0;
      res.json({
        success: true,
        data: {
          items: items.map((item) => {
            const customer = customerById.get(item.customerId.toString());
            return {
              ...item,
              gatewayValidationId: "",
              customer: customer
                ? { name: customer.name ?? "", email: customer.email ?? "" }
                : null,
            };
          }),
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

paymentsRouter.get(
  "/:paymentId",
  authenticate,
  requireRole("CUSTOMER", "MANAGER", "ADMIN"),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.paymentId);
      if (!id) {
        res.status(400).json({ success: false, message: "Invalid payment ID" });
        return;
      }
      const payment = await Payment.findById(id).lean();
      const user = req.authUser;
      if (!payment || !user) {
        res.status(404).json({ success: false, message: "Payment not found" });
        return;
      }
      const booking = await Booking.findById(payment.bookingId)
        .select("bookingReference customerId managerId status event.title event.startsAt packageSnapshot totalAmount currency payment.status")
        .lean();
      const canView =
        user.role === "ADMIN" ||
        canAccessPayment(user.role, user.id, payment) ||
        (user.role === "MANAGER" &&
          booking?.managerId.toString() === user.id);
      if (!canView) {
        res.status(404).json({ success: false, message: "Payment not found" });
        return;
      }
      const customer =
        user.role === "MANAGER" && booking
          ? await getAuthDatabase()
              .collection<AuthUserRecord>("user")
              .findOne(
                { _id: new ObjectId(booking.customerId.toString()) },
                { projection: { name: 1, email: 1 } },
              )
          : null;
      const paymentData =
        user.role === "ADMIN"
          ? payment
          : omitReconciliationMetadata(
              payment as unknown as Record<string, unknown>,
            );
      res.json({
        success: true,
        data: {
          ...paymentData,
          booking: booking
            ? {
                _id: booking._id,
                bookingReference: booking.bookingReference,
                status: booking.status,
                event: booking.event,
                packageSnapshot: booking.packageSnapshot,
                totalAmount: booking.totalAmount,
                currency: booking.currency,
                paymentStatus: booking.payment.status,
              }
            : null,
          ...(user.role === "MANAGER"
            ? {
                customer: customer
                  ? { name: customer.name ?? "", email: customer.email ?? "" }
                  : null,
              }
            : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);
