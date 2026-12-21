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
import { Payment } from "../../models/payment.model.ts";
import {
  buildBookingOverviewPipeline,
  buildManagerPaymentOverviewPipeline,
  buildMonthlyRevenuePipeline,
  buildPaymentOverviewPipeline,
  parseAnalyticsRange,
} from "./analytics.service.ts";
import {
  buildAdminOverviewPipeline,
  parseAdminOverviewQuery,
} from "./admin-overview.service.ts";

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

test("admin overview query supports all time and UTC date ranges", () => {
  const allTime = parseAdminOverviewQuery(
    {},
    new Date("2026-12-19T16:00:00.000Z"),
  );
  assert.equal(allTime.from, undefined);
  assert.equal(allTime.toExclusive, undefined);
  assert.equal(allTime.year, 2026);
  assert.equal(allTime.month, 12);

  const ranged = parseAdminOverviewQuery({
    from: "2026-12-01",
    to: "2026-12-19",
    month: "11",
    year: "2025",
  });
  assert.equal(ranged.from?.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(
    ranged.toExclusive?.toISOString(),
    "2026-12-20T00:00:00.000Z",
  );
  assert.equal(ranged.year, 2025);
  assert.equal(ranged.month, 11);
  assert.throws(() => parseAdminOverviewQuery({ from: "2026-12-01" }));
  assert.throws(() =>
    parseAdminOverviewQuery({ from: "2026-12-20", to: "2026-12-19" }),
  );
  assert.throws(() => parseAdminOverviewQuery({ month: "12" }));
});

test("admin overview reports completed bookings and only verified BDT revenue", () => {
  const pipeline = buildAdminOverviewPipeline(
    parseAdminOverviewQuery({
      from: "2026-12-01",
      to: "2026-12-19",
      month: "12",
      year: "2026",
    }),
  );
  const initialMatch = pipeline[0];
  assert.ok(initialMatch && "$match" in initialMatch);
  assert.deepEqual(initialMatch.$match, {
    status: "COMPLETED",
    progressStatus: "COMPLETED",
  });
  const lookup = pipeline.find((stage) => "$lookup" in stage);
  assert.ok(lookup && "$lookup" in lookup);
  assert.equal(lookup.$lookup.from, Payment.collection.name);
  assert.deepEqual(lookup.$lookup.pipeline?.[0], {
    $match: {
      $expr: { $eq: ["$bookingId", "$$bookingId"] },
      paymentStatus: "SUCCESS",
      currency: "BDT",
      validatedAt: { $type: "date" },
    },
  });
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
    search: "feastora",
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
    "/api/admin/overview",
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
    [401, 401, 401, 401, 401, 401],
  );
});

test("monthly revenue aggregation groups successful validated BDT payments by month", () => {
  const pipeline = buildMonthlyRevenuePipeline(
    parseAnalyticsRange({ from: "2026-01-01", to: "2026-12-19" }),
    {},
  );
  const match = pipeline[0];
  assert.ok(match && "$match" in match);
  const filter = match.$match as Record<string, unknown>;
  assert.equal(filter.currency, "BDT");
  assert.equal(filter.paymentStatus, "SUCCESS");
  assert.ok(filter.validatedAt);
  const group = pipeline.find((stage) => "$group" in stage);
  assert.ok(group && "$group" in group);
  assert.equal(group.$group._id.$dateToString.format, "%Y-%m");
});

test("analytics role endpoints reject unauthenticated access", async (context) => {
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
    "/api/analytics/customer",
    "/api/analytics/manager",
    "/api/analytics/admin",
  ];
  const responses = await Promise.all(
    paths.map((path) => fetch(`http://127.0.0.1:${address.port}${path}`)),
  );
  assert.deepEqual(
    responses.map((response) => response.status),
    [401, 401, 401],
  );
});
