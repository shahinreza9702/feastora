import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { Booking } from "../../models/booking.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { Review } from "../../models/review.model.ts";

export const reviewsRouter = Router();

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
export const createReviewSchema = z
  .object({
    bookingId: objectIdSchema,
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(5).max(500),
  })
  .strict();

async function hasVerifiedPayment(
  booking: {
    _id: mongoose.Types.ObjectId;
    customerId: mongoose.Types.ObjectId;
    payment?: { paymentId?: mongoose.Types.ObjectId };
  },
): Promise<boolean> {
  const paymentId = booking.payment?.paymentId;
  if (!paymentId) return false;
  return Boolean(
    await Payment.exists({
      _id: paymentId,
      bookingId: booking._id,
      customerId: booking.customerId,
      provider: "SSLCOMMERZ",
      currency: "BDT",
      paymentStatus: "SUCCESS",
      validatedAt: { $type: "date" },
    }),
  );
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

reviewsRouter.get("/", async (_req, res, next) => {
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

reviewsRouter.get(
  "/booking/:bookingId",
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    if (!objectIdSchema.safeParse(req.params.bookingId).success) {
      res.status(400).json({ success: false, message: "Invalid booking ID" });
      return;
    }
    try {
      const customerId = new mongoose.Types.ObjectId(req.authUser!.id);
      const booking = await Booking.findOne({
        _id: new mongoose.Types.ObjectId(req.params.bookingId as string),
        customerId,
        status: "COMPLETED",
        progressStatus: "COMPLETED",
        "payment.status": "PAID",
      })
        .select("_id customerId payment.paymentId")
        .lean();
      const review = booking
        ? await Review.findOne({ bookingId: booking._id, customerId })
            .select({ _id: 0, rating: 1, comment: 1, createdAt: 1 })
            .lean()
        : null;
      const eligible = Boolean(booking && (await hasVerifiedPayment(booking)));
      res.json({
        success: true,
        data: { eligible: eligible && !review, review },
      });
    } catch (error) {
      next(error);
    }
  },
);

reviewsRouter.post(
  "/",
  authenticate,
  requireRole("CUSTOMER"),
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
      const booking = await Booking.findOne({
        _id: bookingId,
        customerId,
        status: "COMPLETED",
        progressStatus: "COMPLETED",
        "payment.status": "PAID",
      })
        .select("_id customerId payment.paymentId")
        .lean();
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
