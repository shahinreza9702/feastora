"use client";

import { Bell, Check, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useToast } from "@/components/toast-provider";
import { dashboardApiJson } from "@/lib/dashboard";
import { useAuthSession } from "@/lib/use-auth-session";

interface NotificationItem {
  _id: string;
  type: "BOOKING" | "PAYMENT";
  title: string;
  message: string;
  href: string;
  readAt: string | null;
  createdAt: string;
}

interface NotificationData {
  items: NotificationItem[];
  unreadCount: number;
}

export function NotificationCenter() {
  const toast = useToast();
  const { status } = useAuthSession();
  const [data, setData] = useState<NotificationData | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (status !== "authenticated") return;
    const controller = new AbortController();
    void dashboardApiJson<NotificationData>("/notifications", {
      signal: controller.signal,
    })
      .then(setData)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setErrorMessage(
            error instanceof Error ? error.message : "Notifications could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [status]);

  async function markRead(notification: NotificationItem) {
    if (notification.readAt || !data) return;
    try {
      const updated = await dashboardApiJson<NotificationItem>(
        `/notifications/${encodeURIComponent(notification._id)}/read`,
        { method: "PATCH" },
      );
      setData({
        items: data.items.map((item) =>
          item._id === updated._id ? updated : item,
        ),
        unreadCount: Math.max(0, data.unreadCount - 1),
      });
      toast.success("Notification marked as read.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Notification could not be marked read.";
      setErrorMessage(message);
      toast.error(message);
    }
  }

  async function markAllRead() {
    if (!data || data.unreadCount === 0) return;
    try {
      await dashboardApiJson<{ modifiedCount: number }>("/notifications/read-all", {
        method: "PATCH",
      });
      const readAt = new Date().toISOString();
      setData({
        items: data.items.map((item) => ({ ...item, readAt: item.readAt ?? readAt })),
        unreadCount: 0,
      });
      toast.success("All notifications marked as read.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Notifications could not be marked read.";
      setErrorMessage(message);
      toast.error(message);
    }
  }

  if (status !== "authenticated") return null;

  return (
    <details className="notification-center">
      <summary aria-label={`Notifications${data?.unreadCount ? `, ${data.unreadCount} unread` : ""}`}>
        <Bell aria-hidden="true" size={18} />
        {data?.unreadCount ? (
          <span className="notification-center__count">
            {data.unreadCount > 99 ? "99+" : data.unreadCount}
          </span>
        ) : null}
      </summary>
      <section aria-label="Notifications" className="notification-center__panel">
        <div className="notification-center__heading">
          <strong>Notifications</strong>
          <button
            disabled={!data || data.unreadCount === 0}
            onClick={() => void markAllRead()}
            type="button"
          >
            <CheckCheck aria-hidden="true" size={14} /> Mark all read
          </button>
        </div>
        {errorMessage ? (
          <p className="notice notice--error" role="alert">{errorMessage}</p>
        ) : null}
        {!data && !errorMessage ? (
          <p className="notification-center__empty" role="status">Loading…</p>
        ) : null}
        {data?.items.length === 0 ? (
          <p className="notification-center__empty">You’re all caught up.</p>
        ) : null}
        {data?.items.map((item) => (
          <article
            className={`notification-item${item.readAt ? "" : " notification-item--unread"}`}
            key={item._id}
          >
            <Link href={item.href} onClick={() => void markRead(item)}>
              <strong>{item.title}</strong>
              <span>{item.message}</span>
              <time dateTime={item.createdAt}>
                {new Intl.DateTimeFormat(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(item.createdAt))}
              </time>
            </Link>
            {!item.readAt ? (
              <button
                aria-label={`Mark ${item.title} as read`}
                onClick={() => void markRead(item)}
                type="button"
              >
                <Check aria-hidden="true" size={14} />
              </button>
            ) : null}
          </article>
        ))}
      </section>
    </details>
  );
}
