import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import test from "node:test";
import app from "../../app.ts";
import { buildAdminUserFilter } from "../admin/auth.routes.ts";
import { categorySchema } from "../categories/management.routes.ts";
import {
  adminCreateSchema,
  buildPackageFilter,
  managerPackageFieldsSchema,
  packageListQuerySchema,
} from "../packages/management.routes.ts";
import {
  buildBookingOverviewPipeline,
  buildManagerPaymentOverviewPipeline,
  buildPaymentOverviewPipeline,
  parseAnalyticsRange,
} from "./analytics.service.ts";

test("analytics date range defaults to the last 30 UTC days", () => {
  const range = parseAnalyticsRange(
    {},
    new Date("2026-12-19T16:00:00.000Z"),
  );
  assert.equal(range.from.toISOString(), "2026-11-20T00:00:00.000Z");
  assert.equal(range.to.toISOString(), "2026-12-19T00:00:00.000Z");
  assert.equal(range.toExclusive.toISOString(), "2026-12-20T00:00:00.000Z");
});

test("analytics date range rejects reversed and overlong ranges", () => {
  assert.throws(() =>
    parseAnalyticsRange({ from: "2026-12-20", to: "2026-12-19" }),
  );
  assert.throws(() =>
    parseAnalyticsRange({ from: "2024-01-01", to: "2026-12-19" }),
  );
});

test("manager and customer booking aggregates are scoped to authenticated identity", () => {
  const managerId = "507f1f77bcf86cd799439011";
  const customerId = "507f1f77bcf86cd799439012";
  const range = parseAnalyticsRange(
    { from: "2026-12-01", to: "2026-12-19" },
  );
  const managerMatch = buildBookingOverviewPipeline(
    "MANAGER",
    new mongoose.Types.ObjectId(managerId),
    range,
  )[0];
  assert.ok(managerMatch && "$match" in managerMatch);
  assert.equal(
    (managerMatch.$match as Record<string, { toString(): string }>).managerId.toString(),
    managerId,
  );

  const customerPipeline = buildBookingOverviewPipeline(
    "CUSTOMER",
    new mongoose.Types.ObjectId(customerId),
    range,
  );
  const customerMatch = customerPipeline[0];
  assert.ok(customerMatch && "$match" in customerMatch);
  assert.equal(
    (customerMatch.$match as Record<string, { toString(): string }>).customerId.toString(),
    customerId,
  );
  assert.ok(customerPipeline.some((stage) => "$lookup" in stage));
});

test("verified revenue pipeline includes only successful provider-verified records", () => {
  const pipeline = buildPaymentOverviewPipeline(
    parseAnalyticsRange({ from: "2026-12-01", to: "2026-12-19" }),
    {},
  );
  const facet = pipeline.find((stage) => "$facet" in stage);
  assert.ok(facet && "$facet" in facet);
  const totalStages = facet.$facet.totals;
  assert.ok(totalStages[0] && "$match" in totalStages[0]);
  assert.deepEqual(totalStages[0].$match, { paymentStatus: "SUCCESS" });
});

test("manager revenue aggregation starts from that manager's bookings", () => {
  const managerId = new mongoose.Types.ObjectId("507f1f77bcf86cd799439011");
  const pipeline = buildManagerPaymentOverviewPipeline(
    managerId,
    parseAnalyticsRange({ from: "2026-12-01", to: "2026-12-19" }),
  );
  const scope = pipeline[0];
  assert.ok(scope && "$match" in scope);
  assert.equal(
    (scope.$match as Record<string, { toString(): string }>).managerId.toString(),
    managerId.toString(),
  );
});

test("admin user filters combine account status and search constraints", () => {
  const filter = buildAdminUserFilter({
    page: 1,
    pageSize: 20,
    search: "caterpro",
    role: "MANAGER",
    status: "active",
  });
  assert.equal(filter.role, "MANAGER");
  assert.equal(Array.isArray(filter.$and), true);
  assert.equal((filter.$and as Array<Record<string, unknown>>).length, 2);
});

test("manager package filters always use the authenticated manager ID", () => {
  const query = packageListQuerySchema.parse({
    managerId: "507f1f77bcf86cd799439012",
  });
  const filter = buildPackageFilter(
    query,
    new mongoose.Types.ObjectId("507f1f77bcf86cd799439011"),
  );
  assert.equal(
    (filter.managerId as { toString(): string }).toString(),
    "507f1f77bcf86cd799439011",
  );
});

test("package management schemas enforce server-controlled ownership and admin assignment", () => {
  const packageDetails = {
    name: "Celebration menu",
    description: "A carefully prepared menu for celebrations.",
    categoryId: "507f1f77bcf86cd799439011",
    pricePerPerson: 100,
    minimumGuests: 10,
  };
  assert.equal(managerPackageFieldsSchema.safeParse(packageDetails).success, true);
  assert.equal(
    managerPackageFieldsSchema.safeParse({
      ...packageDetails,
      managerId: "507f1f77bcf86cd799439012",
    }).success,
    false,
  );
  assert.equal(
    managerPackageFieldsSchema.safeParse({ ...packageDetails, isFeatured: true })
      .success,
    false,
  );
  assert.equal(
    managerPackageFieldsSchema.safeParse({
      ...packageDetails,
      slug: "client-supplied-slug",
    }).success,
    false,
  );
  assert.equal(adminCreateSchema.safeParse(packageDetails).success, false);
  assert.equal(
    adminCreateSchema.safeParse({
      ...packageDetails,
      managerId: "507f1f77bcf86cd799439012",
    }).success,
    true,
  );
});

test("category creation accepts a name but rejects a client-supplied slug", () => {
  const categoryDetails = { name: "Garden Parties" };
  assert.equal(categorySchema.safeParse(categoryDetails).success, true);
  assert.equal(
    categorySchema.safeParse({ ...categoryDetails, slug: "garden-parties" }).success,
    false,
  );
});

test("dashboard and management endpoints reject unauthenticated access", async (context) => {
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
  const paths = [
    "/api/dashboard/overview",
    "/api/admin/users",
    "/api/admin/packages",
    "/api/admin/categories",
    "/api/manager/packages",
  ];
  const responses = await Promise.all(
    paths.map((path) => fetch(`http://127.0.0.1:${address.port}${path}`)),
  );
  assert.deepEqual(
    responses.map((response) => response.status),
    [401, 401, 401, 401, 401],
  );
});
