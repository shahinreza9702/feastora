import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  getAuthDatabase,
  type AuthUserRecord,
} from "../../auth/auth.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { isValidRemoteImageUrl } from "../../utils/image-url.ts";

export const authProfileRouter = Router();

const phoneSchema = z
  .string()
  .trim()
  .min(7)
  .max(25)
  .regex(/^[+0-9().\-\s]+$/, "Enter a valid phone number");
const optionalPhoneSchema = z.union([z.literal(""), phoneSchema]).optional();
const optionalAddressSchema = z
  .union([z.literal(""), z.string().trim().min(5).max(250)])
  .optional();
const optionalImageSchema = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .max(1000)
      .refine(isValidRemoteImageUrl, "Image must be a valid HTTP(S) URL"),
  ])
  .optional();
const optionalBusinessDescriptionSchema = z
  .union([z.literal(""), z.string().trim().min(5).max(1000)])
  .optional();

const profileSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: phoneSchema,
    address: optionalAddressSchema,
    image: optionalImageSchema,
    businessName: z.string().trim().min(2).max(100).optional(),
    serviceArea: z.string().trim().min(2).max(120).optional(),
    businessDescription: optionalBusinessDescriptionSchema,
    businessImage: optionalImageSchema,
    contactNumber: optionalPhoneSchema,
    businessAddress: optionalAddressSchema,
  })
  .strict();

interface ProfileDocument {
  _id: ObjectId;
  phone?: string;
  address?: string;
  businessName?: string;
  serviceArea?: string;
  businessDescription?: string;
  businessImage?: string;
  contactNumber?: string;
  businessAddress?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

function managerProfileFields(profile: ProfileDocument | null) {
  return {
    businessName: profile?.businessName ?? "",
    serviceArea: profile?.serviceArea ?? "",
    businessDescription: profile?.businessDescription ?? "",
    businessImage: profile?.businessImage ?? "",
    contactNumber: profile?.contactNumber ?? "",
    businessAddress: profile?.businessAddress ?? "",
  };
}

authProfileRouter.get("/profile", authenticate, async (req, res, next) => {
  try {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ success: false, message: "Authentication is required" });
      return;
    }
    const database = getAuthDatabase();
    const userId = new ObjectId(user.id);
    const [profile, account] = await Promise.all([
      database
        .collection<ProfileDocument>("profile")
        .findOne({ _id: userId }),
      database
        .collection<AuthUserRecord>("user")
        .findOne({ _id: userId }, { projection: { image: 1, phone: 1, address: 1 } }),
    ]);
    res.json({
      success: true,
      data: {
        ...user,
        image:
          typeof account?.image === "string"
            ? account.image
            : user.image ?? null,
        phone: profile?.phone ?? account?.phone ?? user.phone ?? "",
        address: profile?.address ?? account?.address ?? user.address ?? "",
        ...(user.role === "MANAGER" ? managerProfileFields(profile) : {}),
      },
    });
  } catch (error) {
    next(error);
  }
});

authProfileRouter.patch("/profile", authenticate, async (req, res, next) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid profile details",
      errors: parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
    return;
  }

  const user = req.authUser;
  if (!user) {
    res.status(401).json({ success: false, message: "Authentication is required" });
    return;
  }
  const data = parsed.data;
  const hasBusinessFields =
    data.businessName !== undefined ||
    data.serviceArea !== undefined ||
    data.businessDescription !== undefined ||
    data.businessImage !== undefined ||
    data.contactNumber !== undefined ||
    data.businessAddress !== undefined;
  if (user.role === "MANAGER" && (!data.businessName || !data.serviceArea)) {
    res.status(400).json({
      success: false,
      message: "Manager profiles require a business name and service area",
    });
    return;
  }
  if (user.role !== "MANAGER" && hasBusinessFields) {
    res.status(400).json({
      success: false,
      message: "Business details are available only to managers",
    });
    return;
  }

  try {
    const userId = new ObjectId(user.id);
    const database = getAuthDatabase();
    const now = new Date();
    const userSet: Record<string, unknown> = {
      name: data.name,
      phone: data.phone,
      updatedAt: now,
    };
    if (data.address !== undefined) userSet.address = data.address;
    if (data.image !== undefined) {
      userSet.image = data.image === "" ? null : data.image;
    }

    const profileSet: Record<string, unknown> = {
      phone: data.phone,
      updatedAt: now,
    };
    if (data.address !== undefined) profileSet.address = data.address;
    if (user.role === "MANAGER") {
      profileSet.businessName = data.businessName;
      profileSet.serviceArea = data.serviceArea;
      if (data.businessDescription !== undefined) {
        profileSet.businessDescription = data.businessDescription;
      }
      if (data.businessImage !== undefined) {
        profileSet.businessImage = data.businessImage;
      }
      if (data.contactNumber !== undefined) {
        profileSet.contactNumber = data.contactNumber;
      }
      if (data.businessAddress !== undefined) {
        profileSet.businessAddress = data.businessAddress;
      }
    }

    const userUpdate = await database.collection("user").updateOne(
      { _id: userId },
      { $set: userSet },
    );
    if (userUpdate.matchedCount === 0) {
      res.status(404).json({ success: false, message: "User account was not found" });
      return;
    }
    const profileResult = await database.collection("profile").updateOne(
      { _id: userId },
      {
        $set: profileSet,
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
    if (profileResult.matchedCount === 0 && profileResult.upsertedCount === 0) {
      res.status(500).json({ success: false, message: "Profile could not be saved" });
      return;
    }
    const savedProfile = await database
      .collection<ProfileDocument>("profile")
      .findOne({ _id: userId });
    res.json({
      success: true,
      data: {
        ...user,
        name: data.name,
        phone: data.phone,
        address: savedProfile?.address ?? data.address ?? user.address ?? "",
        image:
          data.image !== undefined
            ? data.image === ""
              ? null
              : data.image
            : user.image ?? null,
        ...(user.role === "MANAGER"
          ? managerProfileFields(savedProfile)
          : {}),
      },
    });
  } catch (error) {
    next(error);
  }
});

authProfileRouter.get("/me", authenticate, (req, res) => {
  res.json({ success: true, data: req.authUser });
});

authProfileRouter.get(
  "/customer/me",
  authenticate,
  requireRole("CUSTOMER"),
  (req, res) => {
    res.json({ success: true, data: req.authUser });
  },
);

authProfileRouter.get(
  "/manager/me",
  authenticate,
  requireRole("MANAGER"),
  (req, res) => {
    res.json({ success: true, data: req.authUser });
  },
);

authProfileRouter.get(
  "/admin/me",
  authenticate,
  requireRole("ADMIN"),
  (req, res) => {
    res.json({ success: true, data: req.authUser });
  },
);
