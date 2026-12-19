import { Router } from "express";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";

export const authProfileRouter = Router();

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
