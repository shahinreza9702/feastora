import { Router, type RequestHandler } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { Booking } from "../../models/booking.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { Review } from "../../models/review.model.ts";
import { amountsMatch } from "../payments/payment-workflow.ts";

export const reviewsRouter = createReviewsRouter();

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
export const createReviewSchema = z
  .object({
    bookingId: objectIdSchema,
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(5).max(500),
  })
  .strict();

const gatewayTokenPattern = /^[A-Za-z0-9._-]{1,100}$/;
const blockedReconciliationStatuses = new Set([
  "IN_PROGRESS",
  "UNRESOLVED",
  "EXHAUSTED",
]);

interface ReviewBookingRecord {
  _id: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  status?: string;
  currency?: string;
  totalAmount?: number;
  payment?: {
    status?: string;
    paymentId?: mongoose.Types.ObjectId | null;
    activePaymentId?: mongoose.Types.ObjectId | null;
    transactionId?: string;
  };
}

interface ReviewPaymentRecord {
  _id: mongoose.Types.ObjectId;
  transactionId?: string;
  provider?: string;
  currency?: string;
  amount?: number;
  paymentStatus?: string;
  gatewayStatus?: string;
  gatewayValidationId?: string;
  gatewayTransactionId?: string;
  validatedAt?: Date;
  reconciliationStatus?: string;
}

export function isVerifiedSuccessfulPayment(
  payment: Pick<
    ReviewPaymentRecord,
    | "gatewayStatus"
    | "gatewayValidationId"
    | "gatewayTransactionId"
    | "validatedAt"
    | "reconciliationStatus"
  >,
): boolean {
  const reconciliationStatus = String(
    payment.reconciliationStatus ?? "",
  ).toUpperCase();
  if (blockedReconciliationStatuses.has(reconciliationStatus)) {
    return false;
  }
  if (
    payment.validatedAt instanceof Date &&
    !Number.isNaN(payment.validatedAt.getTime())
  ) {
    return true;
  }
  const gatewayStatus = String(payment.gatewayStatus ?? "")
    .trim()
    .toUpperCase();
  if (gatewayStatus !== "VALID" && gatewayStatus !== "VALIDATED") {
    return false;
  }
  const validationId = String(payment.gatewayValidationId ?? "").trim();
  const gatewayTransactionId = String(
    payment.gatewayTransactionId ?? "",
  ).trim();
  return (
    gatewayTokenPattern.test(validationId) &&
    gatewayTokenPattern.test(gatewayTransactionId)
  );
}

async function hasVerifiedPayment(
  booking: ReviewBookingRecord,
): Promise<boolean> {
  const paymentId = booking.payment?.paymentId;
  const transactionId = booking.payment?.transactionId;
  if (!paymentId || !transactionId || transactionId.trim() === "") return false;
  const activePaymentId = booking.payment?.activePaymentId;
  if (
    activePaymentId &&
    activePaymentId.toString() !== paymentId.toString()
  ) {
    return false;
  }
  if (booking.currency !== "BDT") return false;
  const payment = (await Payment.findOne({
    _id: paymentId,
    bookingId: booking._id,
    customerId: booking.customerId,
    transactionId,
    provider: "SSLCOMMERZ",
    currency: "BDT",
    paymentStatus: "SUCCESS",
  })
    .select(
      "_id transactionId amount currency gatewayStatus gatewayValidationId gatewayTransactionId validatedAt reconciliationStatus",
    )
    .lean()) as unknown as ReviewPaymentRecord | null;
  if (!payment) return false;
  if (payment.transactionId !== transactionId) return false;
  if (!amountsMatch(payment.amount, booking.totalAmount)) return false;
  return isVerifiedSuccessfulPayment(payment);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export interface ReviewsRouterOptions {
  authenticate?: RequestHandler;
  requireCustomer?: RequestHandler;
}

export function createReviewsRouter(
  options: ReviewsRouterOptions = {},
): Router {
  const router = Router();
  const authenticateMiddleware = options.authenticate ?? authenticate;
  const requireCustomer =
    options.requireCustomer ?? requireRole("CUSTOMER");

  router.get("/", async (_req, res, next) => {
    try {
      const reviews = await Review.find({ isPublished: true })
        .sort({ createdAt: -1 })
        .limit(8)
        .select({ _id: 0, rating: 1, comment: 1, createdAt: 1 })
        .lean();
      res.json({ success: true, data: reviews });
    } catch (error) {
      next(error);
    }
  });

  router.get(
    "/booking/:bookingId",
    authenticateMiddleware,
    requireCustomer,
    async (req, res, next) => {
      if (!objectIdSchema.safeParse(req.params.bookingId).success) {
        res.status(400).json({ success: false, message: "Invalid booking ID" });
        return;
      }
      try {
        const customerId = new mongoose.Types.ObjectId(req.authUser!.id);
        const booking = (await Booking.findOne({
          _id: new mongoose.Types.ObjectId(req.params.bookingId as string),
          customerId,
          status: "COMPLETED",
          progressStatus: "COMPLETED",
          "payment.status": "PAID",
        })
          .select(
            "_id customerId status currency totalAmount payment.status payment.paymentId payment.activePaymentId payment.transactionId",
          )
          .lean()) as unknown as ReviewBookingRecord | null;
        const review = booking
          ? await Review.findOne({ bookingId: booking._id, customerId })
              .select({ _id: 0, rating: 1, comment: 1, createdAt: 1 })
              .lean()
          : null;
        const eligible = Boolean(
          booking && (await hasVerifiedPayment(booking)),
        );
        res.json({
          success: true,
          data: { eligible: eligible && !review, review },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/",
    authenticateMiddleware,
    requireCustomer,
    async (req, res, next) => {
      const parsed = createReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Invalid review",
          errors: parsed.error.issues.map(({ path, message }) => ({
            field: path.join("."),
            message,
          })),
        });
        return;
      }

      try {
        const customerId = new mongoose.Types.ObjectId(req.authUser!.id);
        const bookingId = new mongoose.Types.ObjectId(parsed.data.bookingId);
        const booking = (await Booking.findOne({
          _id: bookingId,
          customerId,
          status: "COMPLETED",
          progressStatus: "COMPLETED",
          "payment.status": "PAID",
        })
          .select(
            "_id customerId status currency totalAmount payment.status payment.paymentId payment.activePaymentId payment.transactionId",
          )
          .lean()) as unknown as ReviewBookingRecord | null;
        if (!booking || !(await hasVerifiedPayment(booking))) {
          res.status(409).json({
            success: false,
            message: "Only paid, completed bookings can be reviewed",
          });
          return;
        }

        const review = await Review.create({
          bookingId,
          customerId,
          rating: parsed.data.rating,
          comment: parsed.data.comment,
        });
        res.status(201).json({
          success: true,
          data: {
            eligible: false,
            review: {
              rating: review.rating,
              comment: review.comment,
              createdAt: review.createdAt,
            },
          },
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          res.status(409).json({
            success: false,
            message: "This booking has already been reviewed",
          });
          return;
        }
        next(error);
      }
    },
  );

  return router;
}
