import mongoose from "mongoose";
import { Notification } from "../../models/notification.model.ts";

export interface NotificationInput {
  recipientId: mongoose.Types.ObjectId | string;
  type: "BOOKING" | "PAYMENT";
  title: string;
  message: string;
  href: string;
}

export async function createNotifications(
  notifications: NotificationInput[],
  session?: mongoose.ClientSession,
): Promise<void> {
  if (notifications.length === 0) return;
  const documents = notifications.map((notification) => ({
    ...notification,
    recipientId: new mongoose.Types.ObjectId(notification.recipientId),
  }));
  if (session) {
    await Notification.create(documents, {
      session,
      ordered: true,
    });
    return;
  }
  await Notification.create(documents);
}
