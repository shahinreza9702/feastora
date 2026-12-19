import { Router } from "express";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  getAuthDatabase,
  type AuthUserRecord,
} from "../../auth/auth.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { AUTH_ROLE_NAMES } from "../../auth/roles.ts";

export const adminAuthRouter = Router();

const updateRoleSchema = z.object({ role: z.enum(AUTH_ROLE_NAMES) }).strict();
const userIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const activeAdminRoleLockId = "active-admin-demotion";
const activeAdminRoleLockLeaseMs = 30_000;
const activeAdminRoleLockWaitMs = 5_000;

class ActiveAdminRoleLockError extends Error {}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

async function withActiveAdminRoleLock<T>(operation: () => Promise<T>): Promise<T> {
  const locks = getAuthDatabase().collection<{
    _id: string;
    owner: string;
    expiresAt: Date;
  }>("caterpro_coordination_locks");
  const owner = randomUUID();
  const deadline = Date.now() + activeAdminRoleLockWaitMs;

  while (Date.now() < deadline) {
    let acquired = false;
    try {
      const now = new Date();
      const result = await locks.updateOne(
        {
          _id: activeAdminRoleLockId,
          $or: [{ owner: { $exists: false } }, { expiresAt: { $lte: now } }],
        },
        {
          $set: {
            owner,
            expiresAt: new Date(now.getTime() + activeAdminRoleLockLeaseMs),
          },
        },
        { upsert: true },
      );
      acquired = result.modifiedCount === 1 || result.upsertedCount === 1;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }

    if (acquired) {
      try {
        return await operation();
      } finally {
        await locks.updateOne(
          { _id: activeAdminRoleLockId, owner },
          { $unset: { owner: "", expiresAt: "" } },
        );
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new ActiveAdminRoleLockError(
    "An administrator role change is already in progress; retry shortly",
  );
}

export const userListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(100).optional(),
    role: z.enum(AUTH_ROLE_NAMES).optional(),
    status: z.enum(["active", "banned"]).optional(),
  })
  .strict();

function escapedSearch(value: string): RegExp {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

function isCurrentlyBanned(
  user: Pick<AuthUserRecord, "banned" | "banExpires">,
  now = new Date(),
): boolean {
  return (
    user.banned === true &&
    (!user.banExpires || user.banExpires.getTime() > now.getTime())
  );
}

export function buildAdminUserFilter(
  query: z.infer<typeof userListQuerySchema>,
  now = new Date(),
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (query.role) filter.role = query.role;
  const clauses: Record<string, unknown>[] = [];
  if (query.search) {
    const search = escapedSearch(query.search);
    clauses.push({ $or: [{ name: search }, { email: search }] });
  }
  if (query.status === "banned") {
    clauses.push({
      banned: true,
      $or: [
        { banExpires: { $exists: false } },
        { banExpires: null },
        { banExpires: { $gt: now } },
      ],
    });
  } else if (query.status === "active") {
    clauses.push({
      $or: [
        { banned: { $ne: true } },
        { banned: true, banExpires: { $lte: now } },
      ],
    });
  }
  if (clauses.length > 0) filter.$and = clauses;
  return filter;
}

adminAuthRouter.get("/users", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  const parsed = userListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid user list query",
      errors: parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
    return;
  }

  try {
    const { page, pageSize } = parsed.data;
    const filter = buildAdminUserFilter(parsed.data);
    const users = getAuthDatabase().collection<AuthUserRecord>("user");
    const [items, total] = await Promise.all([
      users
        .find(filter)
        .project({
          name: 1,
          email: 1,
          emailVerified: 1,
          image: 1,
          role: 1,
          banned: 1,
          banExpires: 1,
          createdAt: 1,
          updatedAt: 1,
        })
        .sort({ createdAt: -1, _id: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .toArray(),
      users.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: {
        items: items.map((user) => ({
          id: user._id.toString(),
          name: user.name ?? "",
          email: user.email ?? "",
          emailVerified: user.emailVerified ?? false,
          image: user.image ?? null,
          role: user.role ?? "CUSTOMER",
          banned: isCurrentlyBanned(user),
          banExpires: user.banExpires ?? null,
          createdAt: user.createdAt ?? null,
          updatedAt: user.updatedAt ?? null,
        })),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

adminAuthRouter.get(
  "/users/:userId",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    const parsedUserId = userIdSchema.safeParse(req.params.userId);
    if (!parsedUserId.success) {
      res.status(400).json({ success: false, message: "Invalid user ID" });
      return;
    }

    try {
      const user = await getAuthDatabase()
        .collection<AuthUserRecord>("user")
        .findOne(
          { _id: new ObjectId(parsedUserId.data) },
          {
            projection: {
              name: 1,
              email: 1,
              emailVerified: 1,
              image: 1,
              role: 1,
              banned: 1,
              banExpires: 1,
              createdAt: 1,
              updatedAt: 1,
            },
          },
        );
      if (!user) {
        res.status(404).json({ success: false, message: "User not found" });
        return;
      }
      res.json({
        success: true,
        data: {
          id: user._id.toString(),
          name: user.name ?? "",
          email: user.email ?? "",
          emailVerified: user.emailVerified ?? false,
          image: user.image ?? null,
          role: user.role ?? "CUSTOMER",
          banned: isCurrentlyBanned(user),
          banExpires: user.banExpires ?? null,
          createdAt: user.createdAt ?? null,
          updatedAt: user.updatedAt ?? null,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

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
      const userId = new ObjectId(parsedUserId.data);
      const users = getAuthDatabase().collection<AuthUserRecord>("user");
      const current = await users.findOne(
        { _id: userId },
        { projection: { role: 1 } },
      );

      if (!current) {
        res.status(404).json({ success: false, message: "User not found" });
        return;
      }
      if (
        req.authUser?.id === userId.toHexString() &&
        parsed.data.role !== "ADMIN"
      ) {
        res.status(409).json({
          success: false,
          message: "Administrators cannot change their own role",
        });
        return;
      }
      const changeRole = async (): Promise<"updated" | "last-admin" | "changed"> => {
        if (current.role === "ADMIN" && parsed.data.role !== "ADMIN") {
          const administratorCount = await users.countDocuments({
            role: "ADMIN",
            ...buildAdminUserFilter({
              page: 1,
              pageSize: 1,
              status: "active",
            }),
          });
          if (administratorCount <= 1) return "last-admin";
        }
        const result = await users.updateOne(
          { _id: userId, role: current.role },
          { $set: { role: parsed.data.role, updatedAt: new Date() } },
        );
        return result.matchedCount === 0 ? "changed" : "updated";
      };
      const result =
        current.role === "ADMIN" && parsed.data.role !== "ADMIN"
          ? await withActiveAdminRoleLock(changeRole)
          : await changeRole();
      if (result === "last-admin") {
        res.status(409).json({
          success: false,
          message: "The last active administrator cannot be demoted",
        });
        return;
      }
      if (result === "changed") {
        res.status(409).json({
          success: false,
          message: "The account role changed; reload and retry",
        });
        return;
      }

      res.json({
        success: true,
        data: { userId: parsedUserId.data, role: parsed.data.role },
      });
    } catch (error) {
      if (error instanceof ActiveAdminRoleLockError) {
        res.status(409).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  },
);
