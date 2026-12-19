import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { Category } from "../../models/category.model.ts";
import { generateUniqueSlug } from "../../utils/slug.ts";

export const adminCategoriesRouter = Router();

const categoryIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
export const categorySchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).optional().default(""),
    image: z.string().trim().max(1000).optional().default(""),
    isActive: z.boolean().optional().default(true),
  })
  .strict();
const categoryPatchSchema = categorySchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one category field");
const categoryListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(100).optional(),
    status: z.enum(["active", "inactive"]).optional(),
    sort: z.enum(["nameAsc", "createdDesc"]).default("nameAsc"),
  })
  .strict();

function escapedSearch(value: string): RegExp {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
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

function handleWriteError(res: Response, error: unknown): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  ) {
    res.status(409).json({
      success: false,
      message: "A unique category URL could not be allocated. Try again.",
    });
    return true;
  }
  if (error instanceof mongoose.Error.ValidationError) {
    res.status(400).json({ success: false, message: "Category data failed validation" });
    return true;
  }
  return false;
}

adminCategoriesRouter.get("/", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  const parsed = categoryListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid category list query");
    return;
  }
  try {
    const { page, pageSize, sort } = parsed.data;
    const filter: Record<string, unknown> = {};
    if (parsed.data.status) filter.isActive = parsed.data.status === "active";
    if (parsed.data.search) filter.name = escapedSearch(parsed.data.search);
    const sortBy: Record<string, 1 | -1> =
      sort === "nameAsc"
        ? { name: 1, _id: 1 }
        : { createdAt: -1, _id: 1 };
    const [items, total] = await Promise.all([
      Category.find(filter)
        .sort(sortBy)
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      Category.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: {
        items,
        pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      },
    });
  } catch (error) {
    next(error);
  }
});

adminCategoriesRouter.get("/:id", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  if (!categoryIdSchema.safeParse(id).success) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }
  try {
    const category = await Category.findById(id).lean();
    if (!category) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    res.json({ success: true, data: category });
  } catch (error) {
    next(error);
  }
});

adminCategoriesRouter.post("/", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid category details");
    return;
  }
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      let slug: string;
      try {
        slug = await generateUniqueSlug(parsed.data.name, async (candidate) =>
          Boolean(await Category.exists({ slug: candidate })),
        );
      } catch (error) {
        if (error instanceof RangeError) {
          res.status(400).json({ success: false, message: error.message });
          return;
        }
        throw error;
      }

      try {
        const category = await Category.create({ ...parsed.data, slug });
        res.status(201).json({ success: true, data: category });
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
});

adminCategoriesRouter.patch(
  "/:id",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!categoryIdSchema.safeParse(id).success) {
      res.status(400).json({ success: false, message: "Invalid category ID" });
      return;
    }
    const parsed = categoryPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error, "Invalid category update");
      return;
    }
    try {
      const category = await Category.findByIdAndUpdate(
        new mongoose.Types.ObjectId(id),
        { $set: parsed.data },
        { new: true, runValidators: true },
      ).lean();
      if (!category) {
        res.status(404).json({ success: false, message: "Category not found" });
        return;
      }
      res.json({ success: true, data: category });
    } catch (error) {
      if (handleWriteError(res, error)) return;
      next(error);
    }
  },
);

adminCategoriesRouter.delete(
  "/:id",
  authenticate,
  requireRole("ADMIN"),
  async (req: Request, res: Response, next) => {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!categoryIdSchema.safeParse(id).success) {
      res.status(400).json({ success: false, message: "Invalid category ID" });
      return;
    }
    try {
      const category = await Category.findByIdAndUpdate(
        new mongoose.Types.ObjectId(id),
        { $set: { isActive: false } },
        { new: true, runValidators: true },
      ).lean();
      if (!category) {
        res.status(404).json({ success: false, message: "Category not found" });
        return;
      }
      res.json({ success: true, data: category });
    } catch (error) {
      if (handleWriteError(res, error)) return;
      next(error);
    }
  },
);
