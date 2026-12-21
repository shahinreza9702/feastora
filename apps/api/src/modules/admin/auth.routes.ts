import { Router } from "express";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  getAuth,
  getAuthDatabase,
  type AuthUserRecord,
} from "../../auth/auth.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";
import { AUTH_ROLE_NAMES } from "../../auth/roles.ts";

export const adminAuthRouter = Router();

const updateRoleSchema = z.object({ role: z.enum(AUTH_ROLE_NAMES) }).strict();
const updateStatusSchema = z.object({ active: z.boolean() }).strict();
const createManagerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    phone: z
      .string()
      .trim()
      .min(7)
      .max(25)
      .regex(/^[+0-9().\-\s]+$/, "Enter a valid contact phone number"),
    address: z.string().trim().min(5).max(250),
    password: z
      .string()
      .min(12)
      .max(128)
      .regex(/[a-z]/, "Password must include a lowercase letter")
      .regex(/[A-Z]/, "Password must include an uppercase letter")
      .regex(/[0-9]/, "Password must include a number")
      .regex(/[^A-Za-z0-9]/, "Password must include a symbol"),
  })
  .strict();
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

adminAuthRouter.post("/users", authenticate, requireRole("ADMIN"), async (req, res, next) => {
  const parsed = createManagerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid manager account details",
      errors: parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
    return;
  }

  const { name, password, phone, address } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  try {
    const auth = await getAuth();
    const created = await auth.api.signUpEmail({
      body: { name, email, password, phone, address },
    });
    const userId = new ObjectId(created.user.id);
    const users = getAuthDatabase().collection<AuthUserRecord>("user");
    await users.updateOne(
      { _id: userId },
      {
        $set: {
          role: "MANAGER",
          emailVerified: true,
          updatedAt: new Date(),
        },
      },
    );
    res.status(201).json({
      success: true,
      data: {
        id: userId.toString(),
        name: created.user.name ?? name,
        email: created.user.email ?? email,
        emailVerified: true,
        image: created.user.image ?? null,
        role: "MANAGER",
        banned: false,
        banExpires: null,
        createdAt: created.user.createdAt ?? new Date(),
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      /already exists|duplicate|E11000/i.test(error.message)
    ) {
      res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
      return;
    }
    if (error instanceof Error && /password|email|invalid/i.test(error.message)) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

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
          phone: 1,
          address: 1,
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
          phone: user.phone ?? "",
          address: user.address ?? "",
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
              phone: 1,
              address: 1,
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
          phone: user.phone ?? "",
          address: user.address ?? "",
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

adminAuthRouter.patch(
  "/users/:userId/status",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    const parsedUserId = userIdSchema.safeParse(req.params.userId);
    if (!parsedUserId.success) {
      res.status(400).json({ success: false, message: "Invalid user ID" });
      return;
    }

    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid account status",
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
        { projection: { role: 1, banned: 1 } },
      );
      if (!current) {
        res.status(404).json({ success: false, message: "User not found" });
        return;
      }
      if (!parsed.data.active && req.authUser?.id === userId.toHexString()) {
        res.status(409).json({
          success: false,
          message: "Administrators cannot disable their own account",
        });
        return;
      }

      const update = async (): Promise<"updated" | "last-admin" | "changed"> => {
        if (current.role === "ADMIN" && !parsed.data.active) {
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
          { _id: userId, role: current.role, banned: current.banned },
          {
            $set: { banned: !parsed.data.active, updatedAt: new Date() },
            $unset: { banExpires: "" },
          },
        );
        return result.matchedCount === 0 ? "changed" : "updated";
      };
      const result =
        current.role === "ADMIN" && !parsed.data.active
          ? await withActiveAdminRoleLock(update)
          : await update();
      if (result === "last-admin") {
        res.status(409).json({
          success: false,
          message: "The last active administrator cannot be disabled",
        });
        return;
      }
      if (result === "changed") {
        res.status(409).json({
          success: false,
          message: "The account status changed; reload and retry",
        });
        return;
      }

      res.json({
        success: true,
        data: { userId: parsedUserId.data, active: parsed.data.active },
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
