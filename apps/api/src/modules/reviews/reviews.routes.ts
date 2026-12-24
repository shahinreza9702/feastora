import { Router, type RequestHandler } from "express";
import { ObjectId } from "mongodb";
import mongoose from "mongoose";
import { z } from "zod";
import { getAuthDatabase, type AuthUserRecord } from "../../auth/auth.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { Booking } from "../../models/booking.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { Review } from "../../models/review.model.ts";
import { isValidRemoteImageUrl } from "../../utils/image-url.ts";
import { amountsMatch } from "../payments/payment-workflow.ts";

export const reviewsRouter = createReviewsRouter();

export interface PublishedReviewRecord {
  _id: ObjectId;
  bookingId: ObjectId;
  customerId: ObjectId;
  rating: number;
  comment: string;
  createdAt?: Date;
}

export interface PublicReviewCustomerRecord {
  _id: ObjectId;
  name?: string;
  image?: string | null;
}

export interface PublicReviewBookingRecord {
  _id: ObjectId;
  packageSnapshot?: {
    name?: string;
  };
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: Date;
  customerName: string;
  customerImage: string | null;
  packageName: string | null;
}

function publicText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Builds the public review payload. Only the customer's display name and
 * avatar plus the booked package name are exposed — never email, phone,
 * address, account IDs, or booking IDs.
 */
export function buildPublicReviews(
  reviews: PublishedReviewRecord[],
  customers: PublicReviewCustomerRecord[],
  bookings: PublicReviewBookingRecord[],
): PublicReview[] {
  const customersById = new Map(
    customers.map((customer) => [customer._id.toString(), customer]),
  );
  const bookingsById = new Map(
    bookings.map((booking) => [booking._id.toString(), booking]),
  );

  return reviews.map((review) => {
    const customer = customersById.get(review.customerId.toString());
    const booking = bookingsById.get(review.bookingId.toString());
    const customerName = publicText(customer?.name) || "Feastora guest";
    const customerImage = publicText(customer?.image);
    const packageName = publicText(booking?.packageSnapshot?.name);

    return {
      id: review._id.toString(),
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt ?? new Date(0),
      customerName,
      customerImage:
        customerImage && isValidRemoteImageUrl(customerImage)
          ? customerImage
          : null,
      packageName: packageName || null,
    };
  });
}

function uniqueObjectIds(values: unknown[]): ObjectId[] {
  const ids = new Set<string>();
  for (const value of values) {
    const id = String(value ?? "");
    if (/^[a-f\d]{24}$/i.test(id)) ids.add(id);
  }
  return [...ids].map((id) => new ObjectId(id));
}

export async function listPublishedPublicReviews(): Promise<PublicReview[]> {
  const reviews = (await Review.find({ isPublished: true })
    .sort({ createdAt: -1 })
    .limit(8)
    .select({
      _id: 1,
      bookingId: 1,
      customerId: 1,
      rating: 1,
      comment: 1,
      createdAt: 1,
    })
    .lean()) as unknown as PublishedReviewRecord[];

  if (reviews.length === 0) return [];

  const customerIds = uniqueObjectIds(reviews.map((review) => review.customerId));
  const bookingIds = uniqueObjectIds(reviews.map((review) => review.bookingId));

  const [customers, bookings] = await Promise.all([
    customerIds.length > 0
      ? getAuthDatabase()
          .collection<AuthUserRecord>("user")
          .find({ _id: { $in: customerIds } })
          .project<PublicReviewCustomerRecord>({ name: 1, image: 1 })
          .toArray()
      : Promise.resolve([] as PublicReviewCustomerRecord[]),
    bookingIds.length > 0
      ? (Booking.find({ _id: { $in: bookingIds } })
          .select({ _id: 1, "packageSnapshot.name": 1 })
          .lean() as unknown as Promise<PublicReviewBookingRecord[]>)
      : Promise.resolve([] as PublicReviewBookingRecord[]),
  ]);

  return buildPublicReviews(reviews, customers, bookings);
}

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
  listPublicReviews?: () => Promise<PublicReview[]>;
}

export function createReviewsRouter(
  options: ReviewsRouterOptions = {},
): Router {
  const router = Router();
  const authenticateMiddleware = options.authenticate ?? authenticate;
  const requireCustomer =
    options.requireCustomer ?? requireRole("CUSTOMER");
  const loadPublicReviews =
    options.listPublicReviews ?? listPublishedPublicReviews;

  router.get("/", async (_req, res, next) => {
    try {
      const reviews = await loadPublicReviews();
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
