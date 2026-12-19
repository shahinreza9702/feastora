import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import test from "node:test";
import app from "../../app.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import {
  listQuerySchema,
  publicPackageIdentifierFilter,
} from "./packages.routes.ts";
import { menuItemSchema, packageFieldsSchema } from "./management.routes.ts";

test("public package details accept persisted slugs and legacy ObjectIds", () => {
  assert.deepEqual(
    publicPackageIdentifierFilter("premium-wedding-catering"),
    { slug: "premium-wedding-catering" },
  );
  assert.deepEqual(
    publicPackageIdentifierFilter("507f1f77bcf86cd799439011"),
    { _id: "507f1f77bcf86cd799439011" },
  );
  assert.equal(publicPackageIdentifierFilter("not a slug"), undefined);
});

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

test("menu item images accept empty or remote HTTP(S) URLs only", () => {
  assert.equal(
    menuItemSchema.safeParse({
      name: "Seasonal salad",
      image: "https://i.ibb.co/example/salad.jpg",
    }).success,
    true,
  );
  assert.equal(
    menuItemSchema.safeParse({ name: "Rice", image: "" }).success,
    true,
  );
  assert.equal(
    menuItemSchema.safeParse({
      name: "Unsafe image",
      image: "javascript:alert(1)",
    }).success,
    false,
  );
  assert.equal(
    menuItemSchema.safeParse({
      name: "Credential URL",
      image: "https://user:pass@example.com/image.png",
    }).success,
    false,
  );
});

test("package writes accept menu item images without requiring images on older items", () => {
  const fields = {
    name: "Garden dinner",
    description: "A seasonal package with locally sourced produce.",
    categoryId: "507f1f77bcf86cd799439011",
    pricePerPerson: 1200,
    minimumGuests: 1,
  };
  assert.equal(
    packageFieldsSchema.safeParse({
      ...fields,
      menuItems: [{ name: "Grilled vegetables", image: "https://images.example.test/dish.jpg" }],
    }).success,
    true,
  );
  assert.equal(
    packageFieldsSchema.safeParse({
      ...fields,
      menuItems: [{ name: "Legacy item" }],
    }).success,
    true,
  );
});

test("package model preserves optional dish images and remains compatible with image-less dishes", async () => {
  const packageDetails = {
    managerId: new mongoose.Types.ObjectId(),
    name: "Seasonal table",
    slug: "seasonal-table",
    description: "A seasonal catering package with fresh ingredients.",
    categoryId: new mongoose.Types.ObjectId(),
    pricePerPerson: 1200,
    minimumGuests: 1,
  };
  const withImage = new CateringPackage({
    ...packageDetails,
    menuItems: [{ name: "Garden salad", image: "https://i.ibb.co/garden-salad.jpg" }],
  });
  await withImage.validate();
  assert.equal(withImage.menuItems[0]?.image, "https://i.ibb.co/garden-salad.jpg");

  const withoutImage = new CateringPackage({
    ...packageDetails,
    slug: "seasonal-table-legacy",
    menuItems: [{ name: "Legacy dish" }],
  });
  await withoutImage.validate();
  assert.equal(withoutImage.menuItems[0]?.image, "");

  const invalidImage = new CateringPackage({
    ...packageDetails,
    slug: "seasonal-table-invalid",
    menuItems: [{ name: "Invalid dish", image: "javascript:alert(1)" }],
  });
  await assert.rejects(invalidImage.validate(), /Menu item image must be an HTTP\(S\) URL/);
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
