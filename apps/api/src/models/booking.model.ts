import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    type: {
      type: String,
      enum: ["WEDDING", "BIRTHDAY", "CORPORATE", "PRIVATE_PARTY", "OTHER"],
      required: true,
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    location: { type: String, required: true, trim: true, maxlength: 1000 },
    guestCount: { type: Number, required: true, min: 1, max: 5000 },
    requirements: { type: String, default: "", maxlength: 2000 },
  },
  { _id: false },
);

const statusHistorySchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ["BOOKING_STATUS", "EVENT_PROGRESS"],
      required: true,
    },
    previousValue: { type: String, default: null },
    newValue: { type: String, required: true },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: {
      type: String,
      enum: ["CUSTOMER", "MANAGER", "ADMIN"],
      required: true,
    },
    note: { type: String, default: "", maxlength: 500 },
    occurredAt: { type: Date, required: true },
  },
  { _id: false },
);

const bookingSchema = new mongoose.Schema(
  {
    bookingReference: { type: String, required: true, immutable: true },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    packageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CateringPackage",
      required: true,
    },
    packageSnapshot: {
      name: { type: String, required: true },
      slug: { type: String, required: true },
      image: { type: String, default: "" },
      categoryName: { type: String, default: "" },
    },
    customerContact: {
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, required: true },
    },
    event: { type: eventSchema, required: true },
    pricePerPerson: { type: Number, required: true, min: 1 },
    totalAmount: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: ["BDT"], default: "BDT", immutable: true },
    status: {
      type: String,
      enum: ["PENDING", "CONFIRMED", "REJECTED", "CANCELLED", "COMPLETED"],
      default: "PENDING",
      required: true,
    },
    progressStatus: {
      type: String,
      enum: ["NOT_STARTED", "PREPARATION", "IN_PROGRESS", "COMPLETED"],
      default: "NOT_STARTED",
      required: true,
    },
    managerResponse: {
      response: { type: String, enum: ["CONFIRMED", "REJECTED"] },
      respondedAt: Date,
      actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      note: { type: String, default: "", maxlength: 500 },
    },
    cancellation: {
      cancelledAt: Date,
      actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      reason: { type: String, default: "", maxlength: 500 },
    },
    payment: {
      status: {
        type: String,
        enum: ["UNPAID", "PENDING", "PAID", "FAILED", "REFUNDED"],
        default: "UNPAID",
      },
      provider: { type: String, default: "" },
      providerReference: { type: String, default: "" },
      paymentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Payment",
      },
      transactionId: { type: String, default: "" },
      activePaymentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Payment",
      },
      initiatedAt: Date,
      paidAt: Date,
    },
    statusHistory: { type: [statusHistorySchema], default: [] },
    issueStatus: {
      type: String,
      enum: ["OPEN", "RESOLVED"],
      default: undefined,
      index: true,
    },
    issueNote: { type: String, default: "", maxlength: 1000 },
    issueReportedAt: Date,
    issueResolvedAt: Date,
    issueUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true, versionKey: false },
);

bookingSchema.index({ bookingReference: 1 }, { unique: true });
bookingSchema.index({ customerId: 1, createdAt: -1 });
bookingSchema.index({ managerId: 1, createdAt: -1 });
bookingSchema.index({ createdAt: 1 });
bookingSchema.index({ managerId: 1, status: 1, "event.startsAt": 1 });
bookingSchema.index({ status: 1, "event.startsAt": 1 });

export const Booking =
  mongoose.models.Booking ?? mongoose.model("Booking", bookingSchema);
