import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  getAuthDatabase,
  type AuthUserRecord,
} from "../../auth/auth.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { AUTH_ROLE_NAMES } from "../../auth/roles.ts";

export const adminAuthRouter = Router();

const updateRoleSchema = z.object({
  role: z.enum(AUTH_ROLE_NAMES),
});
const userIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

adminAuthRouter.patch(
  "/users/:userId/role",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    const parsedUserId = userIdSchema.safeParse(req.params.userId);
    if (!parsedUserId.success) {
      res.status(400).json({ success: false, message: "Invalid user ID" });
      return;
    }

    const parsed = updateRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid role",
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join("."),
          message,
        })),
      });
      return;
    }

    try {
      const result = await getAuthDatabase()
        .collection<AuthUserRecord>("user")
        .updateOne(
          { _id: new ObjectId(parsedUserId.data) },
          { $set: { role: parsed.data.role, updatedAt: new Date() } },
        );

      if (result.matchedCount === 0) {
        res.status(404).json({ success: false, message: "User not found" });
        return;
      }

      res.json({
        success: true,
        data: { userId: parsedUserId.data, role: parsed.data.role },
      });
    } catch (error) {
      next(error);
    }
  },
);
