import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import test from "node:test";
import app from "../../app.ts";
import { Booking } from "../../models/booking.model.ts";
import {
  bookingListQuerySchema,
  calculateBookingTotal,
  canAccessBooking,
  canCustomerCancel,
  canManagerRespond,
  canProgressBooking,
  createBookingSchema,
  isActiveManager,
  nextProgressStatus,
} from "./booking-workflow.ts";

function validRequest() {
  const startsAt = new Date(Date.now() + 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);
  return {
    packageId: new mongoose.Types.ObjectId().toString(),
    contactPhone: "+880 1712-345678",
    event: {
      title: "Wedding reception",
      type: "WEDDING",
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      location: "Garden venue, Dhaka",
      guestCount: 100,
      requirements: "Vegetarian options",
    },
  };
}

test("booking request accepts valid event details and rejects client-controlled fields", () => {
  assert.equal(createBookingSchema.safeParse(validRequest()).success, true);

  const tampered = {
    ...validRequest(),
    customerId: new mongoose.Types.ObjectId().toString(),
    managerId: new mongoose.Types.ObjectId().toString(),
    status: "CONFIRMED",
    pricePerPerson: 1,
    totalAmount: 1,
    payment: { status: "PAID" },
  };
  assert.equal(createBookingSchema.safeParse(tampered).success, false);
});

test("booking request rejects invalid guest counts and event date ordering", () => {
  const tooFewGuests = validRequest();
  tooFewGuests.event.guestCount = 0;
  assert.equal(createBookingSchema.safeParse(tooFewGuests).success, false);

  const reversedTimes = validRequest();
  reversedTimes.event.endsAt = new Date(
    new Date(reversedTimes.event.startsAt).getTime() - 60_000,
  ).toISOString();
  assert.equal(createBookingSchema.safeParse(reversedTimes).success, false);

  const pastEvent = validRequest();
  pastEvent.event.startsAt = new Date(Date.now() - 60_000).toISOString();
  assert.equal(createBookingSchema.safeParse(pastEvent).success, false);
});

test("booking totals are computed from the server-supplied rate and guest count", () => {
  assert.equal(calculateBookingTotal(1250, 80), 100000);
  assert.equal(calculateBookingTotal(19.99, 3), 59.97);
});

test("manager progress advances one step and only on confirmed bookings", () => {
  assert.equal(nextProgressStatus("NOT_STARTED"), "PREPARATION");
  assert.equal(nextProgressStatus("PREPARATION"), "IN_PROGRESS");
  assert.equal(nextProgressStatus("IN_PROGRESS"), "COMPLETED");
  assert.equal(nextProgressStatus("COMPLETED"), undefined);
  assert.equal(
    canProgressBooking("CONFIRMED", "PREPARATION", "IN_PROGRESS"),
    true,
  );
  assert.equal(
    canProgressBooking("PENDING", "NOT_STARTED", "PREPARATION"),
    false,
  );
  assert.equal(
    canProgressBooking("CONFIRMED", "NOT_STARTED", "IN_PROGRESS"),
    false,
  );
});

test("booking visibility is limited to its customer, assigned manager, or admin", () => {
  const customerId = new mongoose.Types.ObjectId().toString();
  const managerId = new mongoose.Types.ObjectId().toString();
  const booking = {
    customerId: new mongoose.Types.ObjectId(customerId),
    managerId: new mongoose.Types.ObjectId(managerId),
  };

  assert.equal(canAccessBooking("CUSTOMER", customerId, booking), true);
  assert.equal(canAccessBooking("CUSTOMER", managerId, booking), false);
  assert.equal(canAccessBooking("MANAGER", managerId, booking), true);
  assert.equal(canAccessBooking("MANAGER", customerId, booking), false);
  assert.equal(canAccessBooking("ADMIN", customerId, booking), true);
});

test("customers can cancel pending requests only, and managers can decide pending requests only", () => {
  assert.equal(canCustomerCancel("PENDING"), true);
  assert.equal(canCustomerCancel("CONFIRMED"), false);
  assert.equal(canCustomerCancel("COMPLETED"), false);
  assert.equal(canManagerRespond("PENDING"), true);
  assert.equal(canManagerRespond("CONFIRMED"), false);
});

test("booking assignment accepts only active manager accounts", () => {
  const now = new Date("2027-01-01T00:00:00.000Z");
  assert.equal(isActiveManager({ role: "MANAGER" }, now), true);
  assert.equal(
    isActiveManager(
      { role: "MANAGER", banned: true, banExpires: new Date("2026-12-31T23:59:59Z") },
      now,
    ),
    true,
  );
  assert.equal(
    isActiveManager(
      { role: "MANAGER", banned: true, banExpires: new Date("2027-01-01T00:00:01Z") },
      now,
    ),
    false,
  );
  assert.equal(isActiveManager({ role: "MANAGER", banned: true }, now), false);
  assert.equal(isActiveManager({ role: "CUSTOMER" }, now), false);
});

test("booking list filters validate pagination and date ranges", () => {
  const defaults = bookingListQuerySchema.safeParse({});
  assert.equal(defaults.success, true);
  if (defaults.success) {
    assert.equal(defaults.data.page, 1);
    assert.equal(defaults.data.pageSize, 20);
    assert.equal(defaults.data.sort, "createdDesc");
  }

  assert.equal(bookingListQuerySchema.safeParse({ pageSize: "51" }).success, false);
  assert.equal(bookingListQuerySchema.safeParse({ page: "100001" }).success, false);
  assert.equal(
    bookingListQuerySchema.safeParse({
      from: "2027-02-02",
      to: "2027-02-01",
    }).success,
    false,
  );
  assert.equal(
    bookingListQuerySchema.safeParse({ paymentStatus: "PAID" }).success,
    true,
  );
  assert.equal(
    bookingListQuerySchema.safeParse({ paymentStatus: "INITIATED" }).success,
    false,
  );
});

test("booking documents validate without a database connection", async () => {
  const customerId = new mongoose.Types.ObjectId();
  const now = new Date();
  const booking = new Booking({
    bookingReference: "CP-20270101-TEST0001",
    customerId,
    managerId: new mongoose.Types.ObjectId(),
    packageId: new mongoose.Types.ObjectId(),
    packageSnapshot: {
      name: "Garden menu",
      slug: "garden-menu",
      image: "",
      categoryName: "Events",
    },
    customerContact: {
      name: "Test customer",
      email: "customer@example.test",
      phone: "+880 1712-345678",
    },
    event: {
      title: "Test reception",
      type: "WEDDING",
      startsAt: new Date(now.getTime() + 60 * 60 * 1000),
      endsAt: new Date(now.getTime() + 2 * 60 * 60 * 1000),
      location: "Test venue, Dhaka",
      guestCount: 100,
      requirements: "",
    },
    pricePerPerson: 1000,
    totalAmount: 100000,
    status: "PENDING",
    progressStatus: "NOT_STARTED",
    payment: { status: "UNPAID" },
    statusHistory: [
      {
        kind: "BOOKING_STATUS",
        previousValue: null,
        newValue: "PENDING",
        actorId: customerId,
        actorRole: "CUSTOMER",
        occurredAt: now,
      },
    ],
  });

  await assert.doesNotReject(booking.validate());
  assert.equal(booking.statusHistory.length, 1);
});

test("booking endpoints reject unauthenticated requests before accessing booking data", async (context) => {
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
    fetch(`${baseURL}/api/bookings/my`),
    fetch(`${baseURL}/api/bookings`, { method: "POST" }),
    fetch(`${baseURL}/api/bookings/507f1f77bcf86cd799439011`),
    fetch(`${baseURL}/api/manager/bookings`),
    fetch(`${baseURL}/api/admin/bookings`),
  ]);

  assert.deepEqual(
    responses.map((response) => response.status),
    [401, 401, 401, 401, 401],
  );
});
