import { Router } from "express";
import { Category } from "../../models/category.model.ts";

export const categoriesRouter = Router();

categoriesRouter.get("/", async (_req, res, next) => {
  try {
    const categories = await Category.find({ isActive: true })
      .select("name slug description image")
      .sort({ name: 1 })
      .lean();

    res.json({ success: true, data: categories });
  } catch (error) {
    next(error);
  }
});
