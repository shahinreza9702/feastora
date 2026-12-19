import assert from "node:assert/strict";
import test from "node:test";
import { generateUniqueSlug, slugifyName } from "./slug.ts";

test("slug generation normalizes words and removes unsupported characters", () => {
  assert.equal(slugifyName("  Premium  Wedding Catering! "), "premium-wedding-catering");
  assert.equal(slugifyName("Café & Brunch"), "cafe-brunch");
});

test("slug generation rejects names without a usable slug", async () => {
  assert.equal(slugifyName("💐"), "");
  await assert.rejects(
    generateUniqueSlug("💐", async () => false),
    /at least one letter or number/,
  );
});

test("unique slug generation chooses a numbered suffix when needed", async () => {
  const existing = new Set([
    "wedding-catering",
    "wedding-catering-2",
  ]);
  const slug = await generateUniqueSlug("Wedding Catering", async (value) =>
    existing.has(value),
  );
  assert.equal(slug, "wedding-catering-3");
});
