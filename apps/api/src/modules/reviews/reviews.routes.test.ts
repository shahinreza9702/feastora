import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../../app.ts";
import { createReviewSchema } from "./reviews.routes.ts";

test("review submissions validate rating, length, and allowed fields", () => {
  const bookingId = "507f1f77bcf86cd799439011";
  assert.equal(
    createReviewSchema.safeParse({
      bookingId,
      rating: 5,
      comment: "Wonderful service",
    }).success,
    true,
  );
  assert.equal(
    createReviewSchema.safeParse({
      bookingId,
      rating: 6,
      comment: "Wonderful service",
    }).success,
    false,
  );
  assert.equal(
    createReviewSchema.safeParse({
      bookingId,
      rating: 5,
      comment: "Good",
    }).success,
    false,
  );
  assert.equal(
    createReviewSchema.safeParse({
      bookingId,
      rating: 5,
      comment: "Wonderful service",
      customerId: bookingId,
    }).success,
    false,
  );
});

test("review creation and booking review status require authentication", async (context) => {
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
  const baseURL = `http://127.0.0.1:${address.port}/api/reviews`;
  const [create, status] = await Promise.all([
    fetch(baseURL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookingId: "507f1f77bcf86cd799439011",
        rating: 5,
        comment: "Wonderful service",
      }),
    }),
    fetch(`${baseURL}/booking/507f1f77bcf86cd799439011`),
  ]);
  assert.equal(create.status, 401);
  assert.equal(status.status, 401);
});
