import mongoose from "mongoose";

const contactMessageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, default: "", trim: true, maxlength: 25 },
    subject: {
      type: String,
      enum: ["GENERAL", "BOOKING", "PACKAGE", "PARTNER", "SUPPORT"],
      default: "GENERAL",
      required: true,
    },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ["NEW", "READ", "CLOSED"],
      default: "NEW",
      required: true,
    },
  },
  { timestamps: true },
);

contactMessageSchema.index({ status: 1, createdAt: -1 });

export const ContactMessage =
  mongoose.models.ContactMessage ??
  mongoose.model("ContactMessage", contactMessageSchema);
