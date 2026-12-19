import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getAuthDatabase, type AuthUserRecord } from "../../auth/auth.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { isActiveManager } from "../bookings/booking-workflow.ts";
import { Category } from "../../models/category.model.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import { isValidRemoteImageUrl } from "../../utils/image-url.ts";
import { generateUniqueSlug } from "../../utils/slug.ts";

export const adminPackagesRouter = Router();
export const managerPackagesRouter = Router();

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid ID");
export const menuItemSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    image: z
      .string()
      .trim()
      .max(1000)
      .refine(isValidRemoteImageUrl, "Image must be a valid HTTP(S) URL")
      .optional()
      .default(""),
    description: z.string().trim().max(500).optional().default(""),
    foodCategory: z
      .enum(["Appetizer", "Main Course", "Dessert", "Beverage", "Other"])
      .optional()
      .default("Other"),
  })
  .strict();
export const packageFieldsSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().min(10).max(3000),
    categoryId: objectIdSchema,
    image: z.string().trim().max(1000).optional().default(""),
    gallery: z.array(z.string().trim().max(1000)).max(12).optional().default([]),
    pricePerPerson: z.number().finite().min(1).max(10000000),
    minimumGuests: z.number().int().min(1).max(5000),
    menuItems: z.array(menuItemSchema).max(50).optional().default([]),
    additionalInfo: z.string().trim().max(2000).optional().default(""),
    isAvailable: z.boolean().optional().default(true),
    isFeatured: z.boolean().optional().default(false),
    isVisible: z.boolean().optional().default(true),
  })
  .strict();
export const managerPackageFieldsSchema = packageFieldsSchema.omit({ isFeatured: true });
export const adminCreateSchema = packageFieldsSchema.extend({
  managerId: objectIdSchema,
});
const managerPatchSchema = managerPackageFieldsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one package field");
const adminPatchSchema = packageFieldsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one package field");
export const packageListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(100).optional(),
    categoryId: objectIdSchema.optional(),
    managerId: objectIdSchema.optional(),
    status: z.enum(["active", "unavailable", "hidden", "deleted"]).optional(),
    sort: z.enum(["updatedDesc", "nameAsc", "priceAsc", "priceDesc"]).default("updatedDesc"),
  })
  .strict();

function escapedSearch(value: string): RegExp {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

function parsePackageId(value: string | string[] | undefined): mongoose.Types.ObjectId | undefined {
  return typeof value === "string" && mongoose.isValidObjectId(value)
    ? new mongoose.Types.ObjectId(value)
    : undefined;
}

function sendValidationError(res: Response, error: z.ZodError, message: string): void {
  res.status(400).json({
    success: false,
    message,
    errors: error.issues.map(({ path, message: issueMessage }) => ({
      field: path.join("."),
      message: issueMessage,
    })),
  });
}

async function validateCategory(categoryId: string): Promise<boolean> {
  return Boolean(
    await Category.exists({
      _id: new mongoose.Types.ObjectId(categoryId),
      isActive: true,
    }),
  );
}

async function validateManager(managerId: string): Promise<boolean> {
  const manager = await getAuthDatabase()
    .collection<AuthUserRecord>("user")
    .findOne({
      _id: new ObjectId(managerId),
      role: "MANAGER",
    });
  return Boolean(manager && isActiveManager(manager));
}

export function buildPackageFilter(
  query: z.infer<typeof packageListQuerySchema>,
  managerId?: mongoose.Types.ObjectId,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (managerId) filter.managerId = managerId;
  else if (query.managerId) filter.managerId = new mongoose.Types.ObjectId(query.managerId);
  if (query.categoryId) filter.categoryId = new mongoose.Types.ObjectId(query.categoryId);
  if (query.search) filter.name = escapedSearch(query.search);
  if (query.status === "active") {
    filter.isDeleted = { $ne: true };
    filter.isAvailable = true;
    filter.isVisible = true;
  } else if (query.status === "unavailable") {
    filter.isDeleted = { $ne: true };
    filter.isAvailable = false;
  } else if (query.status === "hidden") {
    filter.isDeleted = { $ne: true };
    filter.isVisible = false;
  } else if (query.status === "deleted") {
    filter.isDeleted = true;
  } else {
    filter.isDeleted = { $ne: true };
  }
  return filter;
}

async function listPackages(
  req: Request,
  res: Response,
  managerId?: mongoose.Types.ObjectId,
): Promise<void> {
  const parsed = packageListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid package list query");
    return;
  }
  const { page, pageSize, sort } = parsed.data;
  const filter = buildPackageFilter(parsed.data, managerId);
  const sortBy: Record<string, 1 | -1> =
    sort === "nameAsc"
      ? { name: 1, _id: 1 }
      : sort === "priceAsc"
        ? { pricePerPerson: 1, _id: 1 }
        : sort === "priceDesc"
          ? { pricePerPerson: -1, _id: 1 }
          : { updatedAt: -1, _id: 1 };
  const [items, total] = await Promise.all([
    CateringPackage.find(filter)
      .populate("categoryId", "name slug")
      .sort(sortBy)
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    CateringPackage.countDocuments(filter),
  ]);
  let responseItems: Array<Record<string, unknown>> = items;
  if (!managerId && items.length > 0) {
    const managerIds = [
      ...new Set(items.map((item) => item.managerId.toString())),
    ];
    const managers = await getAuthDatabase()
      .collection<AuthUserRecord>("user")
      .find(
        { _id: { $in: managerIds.map((id) => new ObjectId(id)) } },
        { projection: { name: 1 } },
      )
      .toArray();
    const managerById = new Map(
      managers.map((manager) => [
        manager._id.toString(),
        { id: manager._id.toString(), name: manager.name },
      ]),
    );
    responseItems = items.map((item) => ({
      ...item,
      manager: managerById.get(item.managerId.toString()) ?? null,
    }));
  }
  res.json({
    success: true,
    data: {
      items: responseItems,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    },
  });
}

function handleWriteError(
  res: Response,
  error: unknown,
): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  ) {
    res.status(409).json({
      success: false,
      message: "A unique package URL could not be allocated. Try again.",
    });
    return true;
  }
  if (error instanceof mongoose.Error.ValidationError) {
    res.status(400).json({ success: false, message: "Package data failed validation" });
    return true;
  }
  return false;
}

adminPackagesRouter.get("/", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  try {
    await listPackages(req, res);
  } catch (error) {
    next(error);
  }
});

managerPackagesRouter.get("/", authenticate, requireRole("MANAGER"), async (req, res, next) => {
  try {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ success: false, message: "Authentication is required" });
      return;
    }
    await listPackages(req, res, new mongoose.Types.ObjectId(user.id));
  } catch (error) {
    next(error);
  }
});

async function getPackage(
  req: Request,
  res: Response,
  managerId?: mongoose.Types.ObjectId,
): Promise<void> {
  const id = parsePackageId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid package ID" });
    return;
  }
  const filter: Record<string, unknown> = {
    _id: id,
    isDeleted: { $ne: true },
  };
  if (managerId) filter.managerId = managerId;
  const item = await CateringPackage.findOne(filter)
    .populate("categoryId", "name slug")
    .lean();
  if (!item) {
    res.status(404).json({ success: false, message: "Package not found" });
    return;
  }
  res.json({ success: true, data: item });
}

adminPackagesRouter.get("/:id", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  try {
    await getPackage(req, res);
  } catch (error) {
    next(error);
  }
});

managerPackagesRouter.get("/:id", authenticate, requireRole("MANAGER"), async (req, res, next) => {
  try {
    if (!req.authUser) {
      res.status(401).json({ success: false, message: "Authentication is required" });
      return;
    }
    await getPackage(req, res, new mongoose.Types.ObjectId(req.authUser.id));
  } catch (error) {
    next(error);
  }
});

async function createPackage(
  res: Response,
  managerId: string,
  data: z.infer<typeof packageFieldsSchema>,
  next: NextFunction,
): Promise<void> {
  if (!(await validateCategory(data.categoryId))) {
    res.status(400).json({ success: false, message: "Choose an active category" });
    return;
  }
  if (!(await validateManager(managerId))) {
    res.status(400).json({ success: false, message: "Choose an active manager account" });
    return;
  }
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      let slug: string;
      try {
        slug = await generateUniqueSlug(data.name, async (candidate) =>
          Boolean(await CateringPackage.exists({ slug: candidate })),
        );
      } catch (error) {
        if (error instanceof RangeError) {
          res.status(400).json({ success: false, message: error.message });
          return;
        }
        throw error;
      }

      try {
        const item = await CateringPackage.create({
          ...data,
          slug,
          managerId: new mongoose.Types.ObjectId(managerId),
          categoryId: new mongoose.Types.ObjectId(data.categoryId),
        });
        res.status(201).json({ success: true, data: item });
        return;
      } catch (error) {
        const duplicate = typeof error === "object" && error !== null && "code" in error && error.code === 11000;
        if (!duplicate || attempt === 4) throw error;
      }
    }
  } catch (error) {
    if (handleWriteError(res, error)) return;
    next(error);
  }
}

adminPackagesRouter.post("/", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  const parsed = adminCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid package details");
    return;
  }
  const { managerId, ...data } = parsed.data;
  await createPackage(res, managerId, data, next);
});

managerPackagesRouter.post("/", authenticate, requireRole("MANAGER"), async (req, res, next) => {
  const parsed = managerPackageFieldsSchema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid package details");
    return;
  }
  if (!req.authUser) {
    res.status(401).json({ success: false, message: "Authentication is required" });
    return;
  }
  await createPackage(
    res,
    req.authUser.id,
    { ...parsed.data, isFeatured: false },
    next,
  );
});

async function updatePackage(
  req: Request,
  res: Response,
  managerId: mongoose.Types.ObjectId | undefined,
  next: NextFunction,
): Promise<void> {
  const id = parsePackageId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid package ID" });
    return;
  }
  const schema = managerId ? managerPatchSchema : adminPatchSchema;
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid package update");
    return;
  }
  if (
    parsed.data.categoryId &&
    !(await validateCategory(parsed.data.categoryId))
  ) {
    res.status(400).json({ success: false, message: "Choose an active category" });
    return;
  }
  const filter: Record<string, unknown> = {
    _id: id,
    isDeleted: { $ne: true },
  };
  if (managerId) filter.managerId = managerId;
  const update = {
    ...parsed.data,
    ...(parsed.data.categoryId
      ? { categoryId: new mongoose.Types.ObjectId(parsed.data.categoryId) }
      : {}),
  };
  try {
    const item = await CateringPackage.findOneAndUpdate(
      filter,
      { $set: update },
      { new: true, runValidators: true },
    )
      .populate("categoryId", "name slug")
      .lean();
    if (!item) {
      res.status(404).json({ success: false, message: "Package not found" });
      return;
    }
    res.json({ success: true, data: item });
  } catch (error) {
    if (handleWriteError(res, error)) return;
    next(error);
  }
}

adminPackagesRouter.patch("/:id", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  await updatePackage(req, res, undefined, next);
});

managerPackagesRouter.patch("/:id", authenticate, requireRole("MANAGER"), async (req, res, next) => {
  if (!req.authUser) {
    res.status(401).json({ success: false, message: "Authentication is required" });
    return;
  }
  await updatePackage(
    req,
    res,
    new mongoose.Types.ObjectId(req.authUser.id),
    next,
  );
});

async function archivePackage(
  req: Request,
  res: Response,
  managerId?: mongoose.Types.ObjectId,
): Promise<void> {
  const id = parsePackageId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid package ID" });
    return;
  }
  const filter: Record<string, unknown> = {
    _id: id,
    isDeleted: { $ne: true },
  };
  if (managerId) filter.managerId = managerId;
  const result = await CateringPackage.updateOne(
    filter,
    { $set: { isDeleted: true, isVisible: false, isAvailable: false } },
    { runValidators: true },
  );
  if (result.matchedCount === 0) {
    res.status(404).json({ success: false, message: "Package not found" });
    return;
  }
  res.json({ success: true, data: { id: id.toString(), isDeleted: true } });
}

adminPackagesRouter.delete("/:id", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  try {
    await archivePackage(req, res);
  } catch (error) {
    next(error);
  }
});

managerPackagesRouter.delete("/:id", authenticate, requireRole("MANAGER"), async (req, res, next) => {
  try {
    if (!req.authUser) {
      res.status(401).json({ success: false, message: "Authentication is required" });
      return;
    }
    await archivePackage(req, res, new mongoose.Types.ObjectId(req.authUser.id));
  } catch (error) {
    next(error);
  }
});
