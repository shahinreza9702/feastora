import { Router, type Response } from "express";
import multer from "multer";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate } from "../../auth/auth.middleware.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import {
  ImageUploadError,
  MAX_IMAGE_SIZE_BYTES,
  uploadImageToImgBB,
} from "./imgbb.service.ts";

export const mediaRouter = Router();

export const uploadResourceTypes = [
  "package",
  "category",
  "profile",
  "business",
] as const;
export type UploadResourceType = (typeof uploadResourceTypes)[number];

const uploadContextSchema = z
  .object({
    resourceType: z.enum(uploadResourceTypes),
    packageId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  })
  .strict();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 0 },
});

export function canUploadImage(
  role: "ADMIN" | "MANAGER" | "CUSTOMER",
  resourceType: UploadResourceType,
): boolean {
  if (resourceType === "package") {
    return role === "ADMIN" || role === "MANAGER";
  }
  if (resourceType === "category") return role === "ADMIN";
  if (resourceType === "profile") return true;
  if (resourceType === "business") {
    return role === "ADMIN" || role === "MANAGER";
  }
  return false;
}

function respondForMulterError(error: unknown, res: Response): boolean {
  if (!(error instanceof multer.MulterError)) return false;
  if (error.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({
      success: false,
      message: "Image files must be 5 MB or smaller.",
    });
  } else {
    res.status(400).json({
      success: false,
      message: "Upload one image using the image field.",
    });
  }
  return true;
}

mediaRouter.post(
  "/images",
  authenticate,
  async (req, res, next) => {
    const parsedContext = uploadContextSchema.safeParse(req.query);
    if (!parsedContext.success) {
      res.status(400).json({
        success: false,
        message: "Select a valid image upload context.",
      });
      return;
    }
    const { resourceType, packageId } = parsedContext.data;
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ success: false, message: "Authentication is required" });
      return;
    }
    if (!canUploadImage(user.role, resourceType)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to upload this image.",
      });
      return;
    }
    if (packageId && resourceType !== "package") {
      res.status(400).json({
        success: false,
        message: "Package scope is only valid for package image uploads.",
      });
      return;
    }
    if (!process.env.IMGBB_API_KEY?.trim()) {
      res.status(503).json({
        success: false,
        message:
          "Image uploads are not configured. Set IMGBB_API_KEY on the API server.",
      });
      return;
    }
    if (packageId) {
      const filter: Record<string, unknown> = {
        _id: new mongoose.Types.ObjectId(packageId),
        isDeleted: { $ne: true },
      };
      if (user.role === "MANAGER") {
        filter.managerId = new mongoose.Types.ObjectId(user.id);
      }
      try {
        if (!(await CateringPackage.exists(filter))) {
          res.status(404).json({
            success: false,
            message: "Package not found in your management scope.",
          });
          return;
        }
      } catch (error) {
        next(error);
        return;
      }
    }

    upload.single("image")(req, res, (error: unknown) => {
      if (error) {
        if (respondForMulterError(error, res)) return;
        next(error);
        return;
      }
      const file = req.file;
      if (!file) {
        res.status(400).json({
          success: false,
          message: "Choose an image file to upload.",
        });
        return;
      }
      void uploadImageToImgBB(
        { buffer: file.buffer, originalName: file.originalname },
        process.env.IMGBB_API_KEY,
      )
        .then((image) => {
          res.status(201).json({ success: true, data: image });
        })
        .catch((uploadError: unknown) => {
          if (uploadError instanceof ImageUploadError) {
            res.status(uploadError.status).json({
              success: false,
              message: uploadError.message,
            });
            return;
          }
          next(uploadError);
        });
    });
  },
);
