import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import mongoose from "mongoose";
import app from "../../app.ts";
import { Notification } from "../../models/notification.model.ts";
import { createNotifications } from "./notifications.service.ts";

test("notification reads and updates require authentication", async (context) => {
  const server = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  context.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  const address = server.address() as AddressInfo;
  const baseURL = `http://127.0.0.1:${address.port}/api/notifications`;
  const responses = await Promise.all([
    fetch(baseURL),
    fetch(`${baseURL}/read-all`, { method: "PATCH" }),
    fetch(`${baseURL}/507f1f77bcf86cd799439011/read`, { method: "PATCH" }),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status),
    [401, 401, 401],
  );
});

test("createNotifications passes session and ordered: true for multiple notifications", async () => {
  const originalCreate = Notification.create;
  const calls: Array<{ documents: unknown; options: unknown }> = [];
  (Notification as any).create = async (documents: unknown, options?: unknown) => {
    calls.push({ documents, options });
    return [];
  };
  const fakeSession = { id: "test-session" };

  try {
    await createNotifications(
      [
        {
          recipientId: "507f1f77bcf86cd799439011",
          type: "PAYMENT",
          title: "Customer title",
          message: "Customer message",
          href: "/dashboard/customer/bookings/507f1f77bcf86cd799439011",
        },
        {
          recipientId: "507f1f77bcf86cd799439012",
          type: "PAYMENT",
          title: "Manager title",
          message: "Manager message",
          href: "/dashboard/manager/bookings/507f1f77bcf86cd799439011",
        },
      ],
      fakeSession as unknown as mongoose.ClientSession,
    );

    assert.equal(calls.length, 1);
    const documents = calls[0]?.documents as Array<Record<string, unknown>>;
    assert.equal(documents.length, 2);
    assert.equal(String(documents[0]?.recipientId), "507f1f77bcf86cd799439011");
    assert.equal(String(documents[1]?.recipientId), "507f1f77bcf86cd799439012");
    const options = calls[0]?.options as Record<string, unknown>;
    assert.equal(options.session, fakeSession);
    assert.equal(options.ordered, true);
  } finally {
    Notification.create = originalCreate;
  }
});

test("createNotifications preserves behavior without a session", async () => {
  const originalCreate = Notification.create;
  const calls: Array<{ documents: unknown; options: unknown }> = [];
  (Notification as any).create = async (documents: unknown, options?: unknown) => {
    calls.push({ documents, options });
    return [];
  };

  try {
    await createNotifications([
      {
        recipientId: "507f1f77bcf86cd799439011",
        type: "BOOKING",
        title: "Booking title",
        message: "Booking message",
        href: "/dashboard/customer/bookings/507f1f77bcf86cd799439011",
      },
      {
        recipientId: "507f1f77bcf86cd799439012",
        type: "BOOKING",
        title: "Manager title",
        message: "Manager message",
        href: "/dashboard/manager/bookings/507f1f77bcf86cd799439011",
      },
    ]);

    assert.equal(calls.length, 1);
    const documents = calls[0]?.documents as Array<Record<string, unknown>>;
    assert.equal(documents.length, 2);
    assert.equal(calls[0]?.options, undefined);
  } finally {
    Notification.create = originalCreate;
  }
});

test("Mongoose rejects multiple notification creates with a session unless ordered is true", async () => {
  await assert.rejects(
    () =>
      Notification.create(
        [
          {
            recipientId: new mongoose.Types.ObjectId(),
            type: "PAYMENT",
            title: "Customer title",
            message: "Customer message",
            href: "/dashboard/customer/bookings/507f1f77bcf86cd799439011",
          },
          {
            recipientId: new mongoose.Types.ObjectId(),
            type: "PAYMENT",
            title: "Manager title",
            message: "Manager message",
            href: "/dashboard/manager/bookings/507f1f77bcf86cd799439011",
          },
        ],
        { session: {} as mongoose.ClientSession },
      ),
    /Cannot call `create\(\)` with a session and multiple documents unless `ordered: true` is set/,
  );
});
