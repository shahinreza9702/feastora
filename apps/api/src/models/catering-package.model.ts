import mongoose from "mongoose";
import { isValidRemoteImageUrl } from "../utils/image-url.ts";

const menuItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    image: {
      type: String,
      default: "",
      validate: {
        validator: isValidRemoteImageUrl,
        message: "Menu item image must be an HTTP(S) URL",
      },
    },
    description: { type: String, default: "", maxlength: 500 },
    foodCategory: {
      type: String,
      enum: ["Appetizer", "Main Course", "Dessert", "Beverage", "Other"],
      default: "Other",
    },
  },
  { _id: true },
);

const cateringPackageSchema = new mongoose.Schema(
  {
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, required: true, maxlength: 3000 },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
      index: true,
    },
    image: { type: String, default: "" },
    gallery: { type: [String], default: [] },
    pricePerPerson: { type: Number, required: true, min: 1, index: true },
    minimumGuests: { type: Number, required: true, min: 1 },
    menuItems: { type: [menuItemSchema], default: [] },
    additionalInfo: { type: String, default: "", maxlength: 2000 },
    isAvailable: { type: Boolean, default: true, index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    isVisible: { type: Boolean, default: true, index: true },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

cateringPackageSchema.index({ slug: 1 }, { unique: true });
cateringPackageSchema.index({ isVisible: 1, isAvailable: 1, isDeleted: 1, pricePerPerson: 1 });
cateringPackageSchema.index({ managerId: 1, isDeleted: 1, updatedAt: -1 });
cateringPackageSchema.index({ name: "text", description: "text" });

export const CateringPackage =
  mongoose.models.CateringPackage ??
  mongoose.model("CateringPackage", cateringPackageSchema);
