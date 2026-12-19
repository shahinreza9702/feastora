import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../../app.ts";

test("payment customer, manager, and administrator routes reject unauthenticated access", async (context) => {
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
  const baseURL = `http://127.0.0.1:${address.port}`;
  const responses = await Promise.all([
    fetch(`${baseURL}/api/payments/my`),
    fetch(`${baseURL}/api/payments/manager`),
    fetch(`${baseURL}/api/payments/admin`),
    fetch(`${baseURL}/api/payments/507f1f77bcf86cd799439011`),
    fetch(`${baseURL}/api/payments/admin/507f1f77bcf86cd799439011`),
    fetch(`${baseURL}/api/payments/initiate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookingId: "507f1f77bcf86cd799439011",
        billingDetails: {
          address: "100 Example Road",
          city: "Dhaka",
          postcode: "1207",
          country: "Bangladesh",
        },
      }),
    }),
  ]);

  assert.deepEqual(
    responses.map((response) => response.status),
    [401, 401, 401, 401, 401, 401],
  );
});
