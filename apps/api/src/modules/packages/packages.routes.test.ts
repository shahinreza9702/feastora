import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../../app.ts";
import { listQuerySchema } from "./packages.routes.ts";

test("package listing query applies pagination and sort defaults", () => {
  const parsed = listQuerySchema.safeParse({});

  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.page, 1);
    assert.equal(parsed.data.pageSize, 12);
    assert.equal(parsed.data.sort, "priceAsc");
  }
});

test("package listing rejects invalid ranges and oversized pages", () => {
  assert.equal(
    listQuerySchema.safeParse({ minPrice: "500", maxPrice: "100" }).success,
    false,
  );
  assert.equal(listQuerySchema.safeParse({ pageSize: "51" }).success, false);
});

test("health endpoint reports an unavailable database without claiming success", async (context) => {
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
  const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
  const result = (await response.json()) as {
    success: boolean;
    data: { database: string };
  };

  assert.equal(response.status, 503);
  assert.equal(result.success, false);
  assert.equal(result.data.database, "disconnected");
});
