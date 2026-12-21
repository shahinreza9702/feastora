import { Router, type Request, type Response } from "express";
import { ZodError } from "zod";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { getDashboardOverview, parseAnalyticsRange } from "./analytics.service.ts";

export const analyticsRouter = Router();

function roleAnalyticsHandler(expectedRole: "CUSTOMER" | "MANAGER" | "ADMIN") {
  return async (req: Request, res: Response, next: (error?: unknown) => void) => {
    try {
      const range = parseAnalyticsRange(req.query);
      if (!req.authUser || req.authUser.role !== expectedRole) {
        res.status(403).json({ success: false, message: "Insufficient permissions" });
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
        res.status(400).json({ success: false, message: "Invalid analytics date range" });
        return;
      }
      next(error);
    }
  };
}

analyticsRouter.get(
  "/customer",
  authenticate,
  requireRole("CUSTOMER"),
  roleAnalyticsHandler("CUSTOMER"),
);

analyticsRouter.get(
  "/manager",
  authenticate,
  requireRole("MANAGER"),
  roleAnalyticsHandler("MANAGER"),
);

analyticsRouter.get(
  "/admin",
  authenticate,
  requireRole("ADMIN"),
  roleAnalyticsHandler("ADMIN"),
);
