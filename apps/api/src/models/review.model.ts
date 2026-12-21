import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      immutable: true,
      unique: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, minlength: 5, maxlength: 500 },
    isPublished: { type: Boolean, default: true, required: true },
  },
  { timestamps: true, versionKey: false },
);

reviewSchema.index({ isPublished: 1, createdAt: -1 });

export const Review =
  mongoose.models.Review ?? mongoose.model("Review", reviewSchema);
