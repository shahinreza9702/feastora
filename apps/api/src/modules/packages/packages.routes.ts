import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Category } from "../../models/category.model.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";

export const packagesRouter = Router();

export const listQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    category: z.string().trim().max(100).optional(),
    minPrice: z.coerce.number().finite().nonnegative().optional(),
    maxPrice: z.coerce.number().finite().nonnegative().optional(),
    sort: z.enum(["priceAsc", "priceDesc"]).default("priceAsc"),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
    featured: z.enum(["true", "false"]).optional(),
  })
  .refine(
    ({ minPrice, maxPrice }) =>
      minPrice === undefined || maxPrice === undefined || minPrice <= maxPrice,
    { message: "minPrice must not exceed maxPrice" },
  );

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function publicPackageIdentifierFilter(
  value: unknown,
): Record<string, string> | undefined {
  if (typeof value !== "string") return undefined;
  if (/^[a-f\d]{24}$/i.test(value)) return { _id: value };
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) return { slug: value };
  return undefined;
}

packagesRouter.get("/", async (req, res, next) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid package query",
      errors: parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
    return;
  }

  try {
    const { search, category, minPrice, maxPrice, sort, page, pageSize, featured } =
      parsed.data;
    const filter: Record<string, unknown> = {
      isVisible: true,
      isAvailable: true,
      isDeleted: false,
    };

    if (search) {
      filter.name = { $regex: escapeRegex(search), $options: "i" };
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.pricePerPerson = {
        ...(minPrice !== undefined ? { $gte: minPrice } : {}),
        ...(maxPrice !== undefined ? { $lte: maxPrice } : {}),
      };
    }
    if (featured === "true") filter.isFeatured = true;
    if (featured === "false") filter.isFeatured = false;

    if (category) {
      const categoryFilter = mongoose.isValidObjectId(category)
        ? { _id: category, isActive: true }
        : { slug: category.toLowerCase(), isActive: true };
      const categoryRecord = await Category.findOne(categoryFilter).select("_id").lean();
      if (!categoryRecord) {
        res.json({
          success: true,
          data: { items: [], total: 0, page, pageSize, totalPages: 0 },
        });
        return;
      }
      filter.categoryId = categoryRecord._id;
    }

    const [items, total] = await Promise.all([
      CateringPackage.find(filter)
        .populate("categoryId", "name slug")
        .sort({ pricePerPerson: sort === "priceDesc" ? -1 : 1, _id: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      CateringPackage.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        items,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  } catch (error) {
    next(error);
  }
});

packagesRouter.get("/:id", async (req, res, next) => {
  const identifier = req.params.id;
  const identifierFilter = publicPackageIdentifierFilter(identifier);
  if (!identifierFilter) {
    res.status(400).json({ success: false, message: "Invalid package identifier" });
    return;
  }

  try {
    const item = await CateringPackage.findOne({
      ...identifierFilter,
      isVisible: true,
      isAvailable: true,
      isDeleted: false,
    })
      .populate("categoryId", "name slug")
      .lean();

    if (!item) {
      res.status(404).json({ success: false, message: "Package not found" });
      return;
    }

    res.json({ success: true, data: item });
  } catch (error) {
    next(error);
  }
});
