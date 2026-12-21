import { Router } from "express";
import { ZodError } from "zod";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import {
  getAdminOverview,
  parseAdminOverviewQuery,
} from "./admin-overview.service.ts";

export const adminOverviewRouter = Router();

adminOverviewRouter.get(
  "/overview",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    try {
      const query = parseAdminOverviewQuery(req.query);
      const data = await getAdminOverview(query);
      res.json({ success: true, data });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          success: false,
          message: "Invalid admin overview query",
        });
        return;
      }
      next(error);
    }
  },
);
