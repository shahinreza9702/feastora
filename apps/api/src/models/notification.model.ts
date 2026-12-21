import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true,
    },
    type: {
      type: String,
      enum: ["BOOKING", "PAYMENT"],
      required: true,
      immutable: true,
    },
    title: { type: String, required: true, maxlength: 100, immutable: true },
    message: { type: String, required: true, maxlength: 240, immutable: true },
    href: { type: String, required: true, maxlength: 200, immutable: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, readAt: 1, createdAt: -1 });

export const Notification =
  mongoose.models.Notification ??
  mongoose.model("Notification", notificationSchema);
