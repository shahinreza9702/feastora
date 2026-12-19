import { Router } from "express";
import { ZodError } from "zod";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { getDashboardOverview, parseAnalyticsRange } from "./analytics.service.ts";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/overview",
  authenticate,
  requireRole("CUSTOMER", "MANAGER", "ADMIN"),
  async (req, res, next) => {
    try {
      const range = parseAnalyticsRange(req.query);
      if (!req.authUser) {
        res.status(401).json({ success: false, message: "Authentication is required" });
        return;
      }
      const data = await getDashboardOverview(req.authUser, range);
      res.json({ success: true, data });
    } catch (error) {
      if (error instanceof RangeError) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      if (error instanceof ZodError) {
        res.status(400).json({
          success: false,
          message: "Invalid analytics date range",
        });
        return;
      }
      next(error);
    }
  },
);
