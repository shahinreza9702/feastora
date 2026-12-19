import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../../app.ts";
import { canUploadImage } from "./media.routes.ts";

test("image upload permissions are role- and resource-specific", () => {
  assert.equal(canUploadImage("MANAGER", "package"), true);
  assert.equal(canUploadImage("MANAGER", "category"), false);
  assert.equal(canUploadImage("ADMIN", "category"), true);
});

test("image uploads reject unauthenticated callers before parsing files", async (context) => {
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
  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/media/images?resourceType=package`,
    { method: "POST" },
  );
  assert.equal(response.status, 401);
});
