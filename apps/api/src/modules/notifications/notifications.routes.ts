import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate } from "../../auth/auth.middleware.ts";
import { Notification } from "../../models/notification.model.ts";

export const notificationsRouter = Router();

const notificationIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const notificationQuerySchema = z
  .object({ unreadOnly: z.enum(["true", "false"]).optional() })
  .strict();

notificationsRouter.get("/", authenticate, async (req, res, next) => {
  const parsed = notificationQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid notification query" });
    return;
  }
  try {
    const recipientId = new mongoose.Types.ObjectId(req.authUser!.id);
    const filter = {
      recipientId,
      ...(parsed.data.unreadOnly === "true" ? { readAt: null } : {}),
    };
    const [items, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .limit(30)
        .select({ recipientId: 0 })
        .lean(),
      Notification.countDocuments({ recipientId, readAt: null }),
    ]);
    res.json({
      success: true,
      data: { items, unreadCount },
    });
  } catch (error) {
    next(error);
  }
});

notificationsRouter.patch("/read-all", authenticate, async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      {
        recipientId: new mongoose.Types.ObjectId(req.authUser!.id),
        readAt: null,
      },
      { $set: { readAt: new Date() } },
    );
    res.json({ success: true, data: { modifiedCount: result.modifiedCount } });
  } catch (error) {
    next(error);
  }
});

notificationsRouter.patch("/:notificationId/read", authenticate, async (req, res, next) => {
  if (!notificationIdSchema.safeParse(req.params.notificationId).success) {
    res.status(400).json({ success: false, message: "Invalid notification ID" });
    return;
  }
  try {
    const notification = await Notification.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(req.params.notificationId as string),
        recipientId: new mongoose.Types.ObjectId(req.authUser!.id),
      },
      { $set: { readAt: new Date() } },
      { new: true },
    )
      .select({ recipientId: 0 })
      .lean();
    if (!notification) {
      res.status(404).json({ success: false, message: "Notification not found" });
      return;
    }
    res.json({ success: true, data: notification });
  } catch (error) {
    next(error);
  }
});
