import { randomBytes } from "node:crypto";
import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { ObjectId } from "mongodb";
import { z } from "zod";
import {
  getAuthDatabase,
  type AuthUserRecord,
} from "../../auth/auth.ts";
import {
  authenticate,
  requireRole,
  type AuthenticatedUser,
} from "../../auth/auth.middleware.ts";
import { Booking } from "../../models/booking.model.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import { createNotifications } from "../notifications/notifications.service.ts";
import {
  actionNoteSchema,
  bookingListQuerySchema,
  calculateBookingTotal,
  canAccessBooking,
  canCustomerCancel,
  canManagerRespond,
  canProgressBooking,
  cancellationSchema,
  createBookingSchema,
  isActiveManager,
  issueReviewSchema,
  progressSchema,
} from "./booking-workflow.ts";

export const bookingsRouter = Router();
export const managerBookingsRouter = Router();
export const adminBookingsRouter = Router();

function sendValidationError(
  res: Response,
  error: z.ZodError,
  message: string,
): void {
  res.status(400).json({
    success: false,
    message,
    errors: error.issues.map(({ path, message: issueMessage }) => ({
      field: path.join("."),
      message: issueMessage,
    })),
  });
}

function getUser(req: Request, res: Response): AuthenticatedUser | undefined {
  if (req.authUser) return req.authUser;
  res.status(401).json({ success: false, message: "Authentication is required" });
  return undefined;
}

function parseId(
  value: string | string[] | undefined,
): mongoose.Types.ObjectId | undefined {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value)) {
    return undefined;
  }
  return new mongoose.Types.ObjectId(value);
}

function bookingReference(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `CP-${date}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

async function findActiveManager(
  managerId: mongoose.Types.ObjectId,
): Promise<AuthUserRecord | null> {
  const manager = await getAuthDatabase()
    .collection<AuthUserRecord>("user")
    .findOne({
      _id: new ObjectId(managerId.toString()),
      role: "MANAGER",
    });

  return manager && isActiveManager(manager) ? manager : null;
}

function buildBookingFilter(
  query: z.infer<typeof bookingListQuerySchema>,
  role: "CUSTOMER" | "MANAGER" | "ADMIN",
  userId: string,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (role === "CUSTOMER") filter.customerId = new mongoose.Types.ObjectId(userId);
  if (role === "MANAGER") filter.managerId = new mongoose.Types.ObjectId(userId);
  if (role === "ADMIN" && query.customerId) {
    filter.customerId = new mongoose.Types.ObjectId(query.customerId);
  }
  if (role === "ADMIN" && query.managerId) {
    filter.managerId = new mongoose.Types.ObjectId(query.managerId);
  }
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter["payment.status"] = query.paymentStatus;
  if (query.issue) filter.issueStatus = query.issue;
  if (query.from || query.to) {
    const startsAt: { $gte?: Date; $lt?: Date } = {};
    if (query.from) startsAt.$gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) {
      const exclusiveEnd = new Date(`${query.to}T00:00:00.000Z`);
      exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
      startsAt.$lt = exclusiveEnd;
    }
    filter["event.startsAt"] = startsAt;
  }
  if (query.search) {
    const search = new RegExp(
      query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    );
    filter.$or = [
      { bookingReference: search },
      { "customerContact.name": search },
      { "customerContact.email": search },
      { "packageSnapshot.name": search },
    ];
  }
  return filter;
}

function bookingSort(
  sort: "eventAsc" | "eventDesc" | "createdDesc",
): Record<string, 1 | -1> {
  if (sort === "eventAsc") return { "event.startsAt": 1 as const };
  if (sort === "eventDesc") return { "event.startsAt": -1 as const };
  return { createdAt: -1 as const };
}

async function listBookings(
  req: Request,
  res: Response,
  role: "CUSTOMER" | "MANAGER" | "ADMIN",
): Promise<void> {
  const user = getUser(req, res);
  if (!user) return;

  const parsed = bookingListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    sendValidationError(res, parsed.error, "Invalid booking list query");
    return;
  }
  if (
    role !== "ADMIN" &&
    (parsed.data.customerId !== undefined || parsed.data.managerId !== undefined)
  ) {
    res.status(400).json({
      success: false,
      message: "Customer and manager filters are available only to administrators",
    });
    return;
  }

  const { page, pageSize, sort } = parsed.data;
  const filter = buildBookingFilter(parsed.data, role, user.id);
  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .sort(bookingSort(sort))
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Booking.countDocuments(filter),
  ]);

  let items: Array<Record<string, unknown>> = bookings;
  if (role === "ADMIN" && bookings.length > 0) {
    const managerIds = [
      ...new Set(bookings.map((booking) => booking.managerId.toString())),
    ];
    const managers = await getAuthDatabase()
      .collection<AuthUserRecord>("user")
      .find({ _id: { $in: managerIds.map((id) => new ObjectId(id)) } })
      .project<{ _id: ObjectId; name?: string; email?: string; role?: string }>({
        name: 1,
        email: 1,
        role: 1,
      })
      .toArray();
    const managerById = new Map(
      managers.map((manager) => [
        manager._id.toString(),
        { name: manager.name ?? "", email: manager.email ?? "" },
      ]),
    );
    items = bookings.map((booking) => ({
      ...booking,
      manager: managerById.get(booking.managerId.toString()) ?? null,
    }));
  }

  res.json({
    success: true,
    data: {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    },
  });
}

function getBookingActionContext(
  req: Request,
  res: Response,
): { id: mongoose.Types.ObjectId; user: AuthenticatedUser } | undefined {
  const user = getUser(req, res);
  if (!user) return undefined;
  const id = parseId(req.params.bookingId);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid booking ID" });
    return undefined;
  }
  return { id, user };
}

async function resolveUpdateConflict(
  res: Response,
  id: mongoose.Types.ObjectId,
  field: "customerId" | "managerId",
  userId: string,
): Promise<void> {
  const booking = await Booking.findById(id).select(`${field} status`).lean();
  if (!booking || booking[field].toString() !== userId) {
    res.status(404).json({ success: false, message: "Booking not found" });
    return;
  }
  res.status(409).json({
    success: false,
    message:
      field === "customerId" && !canCustomerCancel(booking.status)
        ? "Only pending bookings can be cancelled"
        : field === "managerId" && !canManagerRespond(booking.status)
          ? "Manager responses are only allowed for pending bookings"
        : "This booking has already changed and can no longer be updated that way",
  });
}

bookingsRouter.post(
  "/",
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    try {
      const user = getUser(req, res);
      if (!user) return;
      const parsed = createBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid booking request");
        return;
      }

      const packageObjectId = new mongoose.Types.ObjectId(parsed.data.packageId);
      const cateringPackage = await CateringPackage.findOne({
        _id: packageObjectId,
        isAvailable: true,
        isVisible: true,
        isDeleted: false,
      })
        .select("managerId name slug image categoryId pricePerPerson minimumGuests")
        .populate("categoryId", "name")
        .lean();
      if (!cateringPackage) {
        res.status(404).json({
          success: false,
          message: "This catering package is unavailable",
        });
        return;
      }

      if (parsed.data.event.guestCount < cateringPackage.minimumGuests) {
        res.status(400).json({
          success: false,
          message: `This package requires at least ${cateringPackage.minimumGuests} guests`,
        });
        return;
      }

      if (!cateringPackage.managerId) {
        res.status(409).json({
          success: false,
          message: "This package has no assigned catering manager",
        });
        return;
      }
      const manager = await findActiveManager(cateringPackage.managerId);
      if (!manager) {
        res.status(409).json({
          success: false,
          message: "This package is not assigned to an active catering manager",
        });
        return;
      }

      const totalAmount = calculateBookingTotal(
        cateringPackage.pricePerPerson,
        parsed.data.event.guestCount,
      );
      if (
        !Number.isFinite(totalAmount) ||
        totalAmount < 1 ||
        !Number.isSafeInteger(Math.round(totalAmount * 100))
      ) {
        res.status(400).json({
          success: false,
          message: "The calculated booking total is invalid",
        });
        return;
      }

      const now = new Date();
      const booking = await Booking.create({
        bookingReference: bookingReference(),
        customerId: new mongoose.Types.ObjectId(user.id),
        managerId: cateringPackage.managerId,
        packageId: packageObjectId,
        packageSnapshot: {
          name: cateringPackage.name,
          slug: cateringPackage.slug,
          image: cateringPackage.image,
          categoryName:
            cateringPackage.categoryId &&
            typeof cateringPackage.categoryId === "object" &&
            "name" in cateringPackage.categoryId
              ? String(cateringPackage.categoryId.name)
              : "",
        },
        customerContact: {
          name: user.name,
          email: user.email,
          phone: parsed.data.contactPhone,
        },
        event: {
          ...parsed.data.event,
          startsAt: new Date(parsed.data.event.startsAt),
          endsAt: new Date(parsed.data.event.endsAt),
        },
        pricePerPerson: cateringPackage.pricePerPerson,
        totalAmount,
        status: "PENDING",
        progressStatus: "NOT_STARTED",
        payment: { status: "UNPAID" },
        statusHistory: [
          {
            kind: "BOOKING_STATUS",
            previousValue: null,
            newValue: "PENDING",
            actorId: new mongoose.Types.ObjectId(user.id),
            actorRole: "CUSTOMER",
            note: "",
            occurredAt: now,
          },
        ],
      });

      await createNotifications([
        {
          recipientId: booking.managerId,
          type: "BOOKING",
          title: "New booking request",
          message: `A new request is ready to review (${booking.bookingReference}).`,
          href: `/dashboard/manager/bookings/${booking._id}`,
        },
      ]);
      res.status(201).json({ success: true, data: booking });
    } catch (error) {
      next(error);
    }
  },
);

bookingsRouter.get(
  "/my",
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    try {
      await listBookings(req, res, "CUSTOMER");
    } catch (error) {
      next(error);
    }
  },
);

bookingsRouter.get(
  "/:bookingId",
  authenticate,
  requireRole("CUSTOMER", "MANAGER", "ADMIN"),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.bookingId);
      if (!id) {
        res.status(400).json({ success: false, message: "Invalid booking ID" });
        return;
      }
      const booking = await Booking.findById(id).lean();
      if (!booking) {
        res.status(404).json({ success: false, message: "Booking not found" });
        return;
      }
      const user = getUser(req, res);
      if (!user) return;
      if (!canAccessBooking(user.role, user.id, booking)) {
        res.status(404).json({ success: false, message: "Booking not found" });
        return;
      }
      res.json({ success: true, data: booking });
    } catch (error) {
      next(error);
    }
  },
);

bookingsRouter.post(
  "/:bookingId/cancel",
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    try {
      const context = getBookingActionContext(req, res);
      if (!context) return;
      const parsed = cancellationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid cancellation request");
        return;
      }

      const now = new Date();
      const updated = await Booking.findOneAndUpdate(
        {
          _id: context.id,
          customerId: new mongoose.Types.ObjectId(context.user.id),
          status: "PENDING",
        },
        {
          $set: {
            status: "CANCELLED",
            cancellation: {
              cancelledAt: now,
              actorId: new mongoose.Types.ObjectId(context.user.id),
              reason: parsed.data.reason,
            },
          },
          $push: {
            statusHistory: {
              kind: "BOOKING_STATUS",
              previousValue: "PENDING",
              newValue: "CANCELLED",
              actorId: new mongoose.Types.ObjectId(context.user.id),
              actorRole: "CUSTOMER",
              note: parsed.data.reason,
              occurredAt: now,
            },
          },
        },
        { new: true, runValidators: true },
      );
      if (!updated) {
        await resolveUpdateConflict(res, context.id, "customerId", context.user.id);
        return;
      }
      await createNotifications([
        {
          recipientId: updated.managerId,
          type: "BOOKING",
          title: "Booking request cancelled",
          message: `A customer cancelled request ${updated.bookingReference}.`,
          href: `/dashboard/manager/bookings/${updated._id}`,
        },
      ]);
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  },
);

managerBookingsRouter.get(
  "/",
  authenticate,
  requireRole("MANAGER"),
  async (req, res, next) => {
    try {
      await listBookings(req, res, "MANAGER");
    } catch (error) {
      next(error);
    }
  },
);

function managerDecisionRoute(
  status: "CONFIRMED" | "REJECTED",
) {
  return async (req: Request, res: Response, next: (error?: unknown) => void) => {
    try {
      const context = getBookingActionContext(req, res);
      if (!context) return;
      const parsed = actionNoteSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid manager response");
        return;
      }

      const now = new Date();
      const updated = await Booking.findOneAndUpdate(
        {
          _id: context.id,
          managerId: new mongoose.Types.ObjectId(context.user.id),
          status: "PENDING",
        },
        {
          $set: {
            status,
            managerResponse: {
              response: status,
              respondedAt: now,
              actorId: new mongoose.Types.ObjectId(context.user.id),
              note: parsed.data.note,
            },
          },
          $push: {
            statusHistory: {
              kind: "BOOKING_STATUS",
              previousValue: "PENDING",
              newValue: status,
              actorId: new mongoose.Types.ObjectId(context.user.id),
              actorRole: "MANAGER",
              note: parsed.data.note,
              occurredAt: now,
            },
          },
        },
        { new: true, runValidators: true },
      );
      if (!updated) {
        await resolveUpdateConflict(res, context.id, "managerId", context.user.id);
        return;
      }
      await createNotifications([
        {
          recipientId: updated.customerId,
          type: "BOOKING",
          title: "Booking status updated",
          message: `Request ${updated.bookingReference} is now ${status.toLowerCase()}.`,
          href: `/dashboard/customer/bookings/${updated._id}`,
        },
      ]);
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  };
}

managerBookingsRouter.post(
  "/:bookingId/accept",
  authenticate,
  requireRole("MANAGER"),
  managerDecisionRoute("CONFIRMED"),
);
managerBookingsRouter.post(
  "/:bookingId/reject",
  authenticate,
  requireRole("MANAGER"),
  managerDecisionRoute("REJECTED"),
);

managerBookingsRouter.patch(
  "/:bookingId/progress",
  authenticate,
  requireRole("MANAGER"),
  async (req, res, next) => {
    try {
      const context = getBookingActionContext(req, res);
      if (!context) return;
      const parsed = progressSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid event progress update");
        return;
      }

      const current = await Booking.findOne({
        _id: context.id,
        managerId: new mongoose.Types.ObjectId(context.user.id),
      })
        .select("status progressStatus")
        .lean();
      if (!current) {
        res.status(404).json({ success: false, message: "Booking not found" });
        return;
      }
      if (
        !canProgressBooking(
          current.status,
          current.progressStatus,
          parsed.data.progressStatus,
        )
      ) {
        res.status(409).json({
          success: false,
          message: "Event progress must advance one step on a confirmed booking",
        });
        return;
      }

      const now = new Date();
      const history = [
        {
          kind: "EVENT_PROGRESS",
          previousValue: current.progressStatus,
          newValue: parsed.data.progressStatus,
          actorId: new mongoose.Types.ObjectId(context.user.id),
          actorRole: "MANAGER",
          note: parsed.data.note,
          occurredAt: now,
        },
      ];
      const update: {
        $set: Record<string, unknown>;
        $push: { statusHistory: { $each: typeof history } };
      } = {
        $set: { progressStatus: parsed.data.progressStatus },
        $push: { statusHistory: { $each: history } },
      };
      if (parsed.data.progressStatus === "COMPLETED") {
        update.$set.status = "COMPLETED";
        update.$push.statusHistory.$each.push({
          kind: "BOOKING_STATUS",
          previousValue: "CONFIRMED",
          newValue: "COMPLETED",
          actorId: new mongoose.Types.ObjectId(context.user.id),
          actorRole: "MANAGER",
          note: parsed.data.note,
          occurredAt: now,
        });
      }

      const updated = await Booking.findOneAndUpdate(
        {
          _id: context.id,
          managerId: new mongoose.Types.ObjectId(context.user.id),
          status: "CONFIRMED",
          progressStatus: current.progressStatus,
        },
        update,
        { new: true, runValidators: true },
      );
      if (!updated) {
        await resolveUpdateConflict(res, context.id, "managerId", context.user.id);
        return;
      }
      await createNotifications([
        {
          recipientId: updated.customerId,
          type: "BOOKING",
          title: "Event progress updated",
          message: `Progress for booking ${updated.bookingReference} has changed.`,
          href: `/dashboard/customer/bookings/${updated._id}`,
        },
      ]);
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  },
);

adminBookingsRouter.get(
  "/",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    try {
      await listBookings(req, res, "ADMIN");
    } catch (error) {
      next(error);
    }
  },
);

adminBookingsRouter.get(
  "/:bookingId",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.bookingId);
      if (!id) {
        res.status(400).json({ success: false, message: "Invalid booking ID" });
        return;
      }
      const booking = await Booking.findById(id).lean();
      if (!booking) {
        res.status(404).json({ success: false, message: "Booking not found" });
        return;
      }
      const manager = await getAuthDatabase()
        .collection<AuthUserRecord>("user")
        .findOne(
          { _id: new ObjectId(booking.managerId.toString()) },
          { projection: { name: 1, email: 1 } },
        );
      res.json({
        success: true,
        data: {
          ...booking,
          manager: manager
            ? { name: manager.name ?? "", email: manager.email ?? "" }
            : null,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

adminBookingsRouter.patch(
  "/:bookingId/issue",
  authenticate,
  requireRole("ADMIN"),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.bookingId);
      if (!id) {
        res.status(400).json({ success: false, message: "Invalid booking ID" });
        return;
      }
      const parsed = issueReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error, "Invalid issue review");
        return;
      }
      const user = getUser(req, res);
      if (!user) return;
      const now = new Date();
      const updated = await Booking.findByIdAndUpdate(
        id,
        {
          $set: {
            issueStatus: parsed.data.status,
            issueNote: parsed.data.note,
            issueUpdatedBy: new mongoose.Types.ObjectId(user.id),
            ...(parsed.data.status === "OPEN"
              ? { issueReportedAt: now, issueResolvedAt: null }
              : { issueResolvedAt: now }),
          },
        },
        { new: true, runValidators: true },
      ).lean();
      if (!updated) {
        res.status(404).json({ success: false, message: "Booking not found" });
        return;
      }
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  },
);
