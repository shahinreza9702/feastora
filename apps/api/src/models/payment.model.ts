import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      immutable: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    transactionId: { type: String, required: true, unique: true, immutable: true },
    provider: {
      type: String,
      enum: ["SSLCOMMERZ"],
      default: "SSLCOMMERZ",
      immutable: true,
    },
    amount: { type: Number, required: true, min: 10, max: 500000, immutable: true },
    currency: { type: String, enum: ["BDT"], required: true, immutable: true },
    paymentStatus: {
      type: String,
      enum: ["INITIATED", "PENDING", "SUCCESS", "FAILED", "CANCELLED"],
      required: true,
      default: "INITIATED",
    },
    gatewayStatus: { type: String, default: "", maxlength: 20 },
    gatewayValidationId: { type: String, default: "", maxlength: 100 },
    gatewayTransactionId: { type: String, default: "", maxlength: 100 },
    failureReason: { type: String, default: "", maxlength: 200 },
    initiatedAt: { type: Date, required: true, immutable: true },
    validatedAt: Date,
    processedAt: Date,
    completedAt: Date,
    reconciliationStatus: {
      type: String,
      enum: [
        "NOT_STARTED",
        "IN_PROGRESS",
        "UNRESOLVED",
        "RESOLVED",
        "EXHAUSTED",
      ],
      default: "NOT_STARTED",
    },
    reconciliationAttempts: { type: Number, default: 0, min: 0 },
    lastReconciliationAt: Date,
    nextReconciliationAt: Date,
    reconciliationFailureReason: { type: String, default: "", maxlength: 200 },
  },
  { timestamps: true, versionKey: false },
);

paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ bookingId: 1, createdAt: -1 });
paymentSchema.index({ paymentStatus: 1, createdAt: -1 });
paymentSchema.index({
  paymentStatus: 1,
  reconciliationStatus: 1,
  nextReconciliationAt: 1,
  createdAt: 1,
});
paymentSchema.index(
  { bookingId: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentStatus: "SUCCESS" },
  },
);

export const Payment =
  mongoose.models.Payment ?? mongoose.model("Payment", paymentSchema);
