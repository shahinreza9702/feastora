import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import mongoose from "mongoose";
import { ObjectId } from "mongodb";
import app from "../../app.ts";
import { Booking } from "../../models/booking.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { Review } from "../../models/review.model.ts";
import {
  buildPublicReviews,
  createReviewSchema,
  createReviewsRouter,
  type PublicReview,
} from "./reviews.routes.ts";

type Doc = Record<string, any>;

const CUSTOMER_ID = new mongoose.Types.ObjectId();
const OTHER_CUSTOMER_ID = new mongoose.Types.ObjectId();
const TRANSACTION_ID = "CPTEST1234567890ABCDEF";
const VALIDATION_ID = "VAL-TEST-123";
const AMOUNT = 13000;
const VERIFIED_AT = new Date("2026-01-01T00:00:00.000Z");

interface ReviewStore {
  booking: Doc;
  payment: Doc;
  reviews: Doc[];
}

function getPath(doc: Doc, path: string): unknown {
  let current: unknown = doc;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Doc)[part];
  }
  return current;
}

function matchesFilter(doc: Doc, filter: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    const actual = getPath(doc, key);
    if (
      expected instanceof mongoose.Types.ObjectId ||
      actual instanceof mongoose.Types.ObjectId
    ) {
      if (String(actual ?? "") !== String(expected ?? "")) return false;
      continue;
    }
    if (actual !== expected) return false;
  }
  return true;
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as T;
  }
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value instanceof mongoose.Types.ObjectId) {
    return new mongoose.Types.ObjectId(value.toString()) as T;
  }
  if (value !== null && typeof value === "object") {
    const clone: Doc = {};
    for (const [key, item] of Object.entries(value as Doc)) {
      clone[key] = cloneValue(item);
    }
    return clone as T;
  }
  return value;
}

function createQuery<T>(getValue: () => T): any {
  const resolve = () => Promise.resolve().then(() => cloneValue(getValue()));
  const query: any = {
    select: () => query,
    lean: () => resolve(),
    then: (onFulfilled?: unknown, onRejected?: unknown) =>
      resolve().then(onFulfilled as never, onRejected as never),
    catch: (onRejected?: unknown) => resolve().catch(onRejected as never),
    finally: (onFinally?: unknown) => resolve().finally(onFinally as never),
  };
  return query;
}

function createReviewFixture(
  overrides: {
    payment?: Doc;
    booking?: Doc;
    reviews?: Doc[];
  } = {},
): ReviewStore {
  const paymentId = new mongoose.Types.ObjectId();
  const bookingId = new mongoose.Types.ObjectId();
  const payment: Doc = {
    _id: paymentId,
    bookingId,
    customerId: CUSTOMER_ID,
    transactionId: TRANSACTION_ID,
    provider: "SSLCOMMERZ",
    currency: "BDT",
    amount: AMOUNT,
    paymentStatus: "SUCCESS",
    gatewayStatus: "VALID",
    gatewayValidationId: VALIDATION_ID,
    gatewayTransactionId: "BANK-TEST-123",
    validatedAt: new Date(VERIFIED_AT),
    reconciliationStatus: "RESOLVED",
    ...overrides.payment,
  };
  const defaultBookingPayment: Doc = {
    status: "PAID",
    paymentId,
    activePaymentId: paymentId,
    transactionId: TRANSACTION_ID,
  };
  const booking: Doc = {
    _id: bookingId,
    customerId: CUSTOMER_ID,
    status: "COMPLETED",
    progressStatus: "COMPLETED",
    currency: "BDT",
    totalAmount: AMOUNT,
    ...overrides.booking,
    payment: {
      ...defaultBookingPayment,
      ...(overrides.booking?.payment as Doc | undefined),
    },
  };
  return {
    booking,
    payment,
    reviews: overrides.reviews ?? [],
  };
}

function installReviewModels(store: ReviewStore): () => void {
  const original = {
    bookingFindOne: Booking.findOne,
    paymentFindOne: Payment.findOne,
    reviewFindOne: Review.findOne,
    reviewCreate: Review.create,
  };

  (Booking as any).findOne = (filter: Record<string, unknown>) =>
    createQuery(
      () => (matchesFilter(store.booking, filter) ? store.booking : null),
    );
  (Payment as any).findOne = (filter: Record<string, unknown>) =>
    createQuery(
      () => (matchesFilter(store.payment, filter) ? store.payment : null),
    );
  (Review as any).findOne = (filter: Record<string, unknown>) =>
    createQuery(
      () =>
        store.reviews.find((review) => matchesFilter(review, filter)) ?? null,
    );
  (Review as any).create = async (document: Doc) => {
    if (
      store.reviews.some(
        (review) =>
          String(review.bookingId) === String(document.bookingId),
      )
    ) {
      throw Object.assign(new Error("duplicate review"), { code: 11000 });
    }
    const created: Doc = {
      _id: new mongoose.Types.ObjectId(),
      ...cloneValue(document),
      isPublished: true,
      createdAt: new Date(VERIFIED_AT),
    };
    store.reviews.push(created);
    return cloneValue(created);
  };

  return () => {
    (Booking as any).findOne = original.bookingFindOne;
    (Payment as any).findOne = original.paymentFindOne;
    (Review as any).findOne = original.reviewFindOne;
    (Review as any).create = original.reviewCreate;
  };
}

function createReviewTestApp(): Express {
  const authenticateMock: RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const role = req.header("x-test-role");
    const userId = req.header("x-test-user");
    if (!role || !userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    (req as any).authUser = { id: userId, role };
    next();
  };
  const requireCustomer: RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    if ((req as any).authUser?.role !== "CUSTOMER") {
      res.status(403).json({ success: false, message: "Customer access is required" });
      return;
    }
    next();
  };
  const reviewApp = express();
  reviewApp.use(express.json());
  reviewApp.use(
    "/api/reviews",
    createReviewsRouter({
      authenticate: authenticateMock,
      requireCustomer,
    }),
  );
  return reviewApp;
}

async function withReviewServer(
  run: (baseURL: string) => Promise<void>,
  reviewApp: Express = createReviewTestApp(),
): Promise<void> {
  const server = reviewApp.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  try {
    const address = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${address.port}/api/reviews`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function authHeaders(
  userId: mongoose.Types.ObjectId = CUSTOMER_ID,
  role = "CUSTOMER",
): Record<string, string> {
  return {
    "x-test-user": userId.toString(),
    "x-test-role": role,
  };
}

async function getReviewEligibility(
  baseURL: string,
  bookingId: string,
  userId: mongoose.Types.ObjectId = CUSTOMER_ID,
): Promise<{ status: number; body: any }> {
  const response = await fetch(`${baseURL}/booking/${bookingId}`, {
    headers: authHeaders(userId),
  });
  return { status: response.status, body: await response.json() };
}

async function submitReview(
  baseURL: string,
  bookingId: string,
  userId: mongoose.Types.ObjectId = CUSTOMER_ID,
): Promise<{ status: number; body: any }> {
  const response = await fetch(baseURL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId),
    },
    body: JSON.stringify({
      bookingId,
      rating: 5,
      comment: "Wonderful service",
    }),
  });
  return { status: response.status, body: await response.json() };
}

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

test("automatically settled paid booking can be reviewed", async () => {
  const store = createReviewFixture();
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const before = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(before.status, 200);
      assert.equal(before.body.data.eligible, true);
      assert.equal(before.body.data.review, null);

      const created = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(created.status, 201);
      assert.equal(created.body.success, true);
      assert.equal(created.body.data.eligible, false);
      assert.equal(created.body.data.review.rating, 5);
      assert.equal(store.reviews.length, 1);
    });
  } finally {
    restore();
  }
});

test("genuinely verified reconciled payment without validatedAt can be reviewed", async () => {
  const store = createReviewFixture({
    payment: {
      validatedAt: undefined,
      gatewayStatus: "VALIDATED",
      gatewayValidationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-TEST-123",
      reconciliationStatus: "RESOLVED",
    },
  });
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const eligibility = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(eligibility.status, 200);
      assert.equal(eligibility.body.data.eligible, true);

      const created = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(created.status, 201);
      assert.equal(store.reviews.length, 1);
    });
  } finally {
    restore();
  }
});

test("unverified payment cannot be reviewed", async () => {
  const store = createReviewFixture({
    payment: {
      validatedAt: undefined,
      gatewayStatus: "",
      gatewayValidationId: "",
      gatewayTransactionId: "",
      reconciliationStatus: "NOT_STARTED",
    },
  });
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const eligibility = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(eligibility.status, 200);
      assert.equal(eligibility.body.data.eligible, false);

      const created = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(created.status, 409);
      assert.equal(store.reviews.length, 0);
    });
  } finally {
    restore();
  }
});

test("pending payment cannot be reviewed", async () => {
  const store = createReviewFixture({
    payment: { paymentStatus: "PENDING", validatedAt: undefined },
    booking: { payment: { status: "PENDING" } },
  });
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const eligibility = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(eligibility.status, 200);
      assert.equal(eligibility.body.data.eligible, false);

      const created = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(created.status, 409);
      assert.equal(store.reviews.length, 0);
    });
  } finally {
    restore();
  }
});

test("failed payment cannot be reviewed", async () => {
  const store = createReviewFixture({
    payment: { paymentStatus: "FAILED", validatedAt: undefined },
  });
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const eligibility = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(eligibility.status, 200);
      assert.equal(eligibility.body.data.eligible, false);

      const created = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(created.status, 409);
      assert.equal(store.reviews.length, 0);
    });
  } finally {
    restore();
  }
});

test("incomplete booking cannot be reviewed", async () => {
  for (const incomplete of [
    { status: "CONFIRMED", progressStatus: "COMPLETED" },
    { status: "COMPLETED", progressStatus: "IN_PROGRESS" },
  ]) {
    const store = createReviewFixture({ booking: incomplete });
    const restore = installReviewModels(store);
    try {
      await withReviewServer(async (baseURL) => {
        const eligibility = await getReviewEligibility(
          baseURL,
          store.booking._id.toString(),
        );
        assert.equal(eligibility.status, 200);
        assert.equal(eligibility.body.data.eligible, false);

        const created = await submitReview(
          baseURL,
          store.booking._id.toString(),
        );
        assert.equal(created.status, 409);
        assert.equal(store.reviews.length, 0);
      });
    } finally {
      restore();
    }
  }
});

test("another customer's booking cannot be reviewed", async () => {
  const store = createReviewFixture();
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const eligibility = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
        OTHER_CUSTOMER_ID,
      );
      assert.equal(eligibility.status, 200);
      assert.equal(eligibility.body.data.eligible, false);

      const created = await submitReview(
        baseURL,
        store.booking._id.toString(),
        OTHER_CUSTOMER_ID,
      );
      assert.equal(created.status, 409);
      assert.equal(store.reviews.length, 0);
    });
  } finally {
    restore();
  }
});

test("duplicate review is rejected", async () => {
  const store = createReviewFixture();
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const first = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(first.status, 201);
      assert.equal(store.reviews.length, 1);

      const duplicate = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.message, "This booking has already been reviewed");
      assert.equal(store.reviews.length, 1);
    });
  } finally {
    restore();
  }
});

test("payment validation failure cannot enable review", async () => {
  for (const reconciliationStatus of ["UNRESOLVED", "EXHAUSTED"]) {
    const store = createReviewFixture({
      payment: {
        validatedAt: undefined,
        gatewayStatus: "VALID",
        gatewayValidationId: VALIDATION_ID,
        gatewayTransactionId: "BANK-TEST-123",
        reconciliationStatus,
      },
    });
    const restore = installReviewModels(store);
    try {
      await withReviewServer(async (baseURL) => {
        const eligibility = await getReviewEligibility(
          baseURL,
          store.booking._id.toString(),
        );
        assert.equal(eligibility.status, 200);
        assert.equal(eligibility.body.data.eligible, false);

        const created = await submitReview(
          baseURL,
          store.booking._id.toString(),
        );
        assert.equal(created.status, 409);
        assert.equal(store.reviews.length, 0);
      });
    } finally {
      restore();
    }
  }
});

test("existing valid review behavior remains unchanged", async () => {
  const store = createReviewFixture();
  store.reviews.push({
    _id: new mongoose.Types.ObjectId(),
    bookingId: store.booking._id,
    customerId: CUSTOMER_ID,
    rating: 4,
    comment: "Great experience",
    isPublished: true,
    createdAt: new Date(VERIFIED_AT),
  });
  const restore = installReviewModels(store);
  try {
    await withReviewServer(async (baseURL) => {
      const eligibility = await getReviewEligibility(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(eligibility.status, 200);
      assert.equal(eligibility.body.data.eligible, false);
      assert.equal(eligibility.body.data.review.rating, 4);
      assert.equal(eligibility.body.data.review.comment, "Great experience");

      const duplicate = await submitReview(
        baseURL,
        store.booking._id.toString(),
      );
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.message, "This booking has already been reviewed");
      assert.equal(store.reviews.length, 1);
    });
  } finally {
    restore();
  }
});

test("public review mapping exposes only safe editorial fields", () => {
  const reviewId = new ObjectId();
  const customerId = new ObjectId();
  const bookingId = new ObjectId();
  const createdAt = new Date("2026-02-14T10:30:00.000Z");

  const reviews = buildPublicReviews(
    [
      {
        _id: reviewId,
        bookingId,
        customerId,
        rating: 5,
        comment: "A wonderful evening from start to finish.",
        createdAt,
      },
    ],
    [
      {
        _id: customerId,
        name: "  Ayesha Rahman  ",
        image: "https://images.example.test/ayesha.jpg",
        // Extra account fields must never reach the public payload.
        email: "ayesha@example.test",
        phone: "+8801700000000",
        address: "Private address",
      } as any,
    ],
    [
      {
        _id: bookingId,
        packageSnapshot: { name: "  Premium Wedding Table  " },
      },
    ],
  );

  assert.deepEqual(reviews, [
    {
      id: reviewId.toString(),
      rating: 5,
      comment: "A wonderful evening from start to finish.",
      createdAt,
      customerName: "Ayesha Rahman",
      customerImage: "https://images.example.test/ayesha.jpg",
      packageName: "Premium Wedding Table",
    },
  ]);
  assert.deepEqual(Object.keys(reviews[0] ?? {}).sort(), [
    "comment",
    "createdAt",
    "customerImage",
    "customerName",
    "id",
    "packageName",
    "rating",
  ]);
  const serialized = JSON.stringify(reviews);
  assert.equal(serialized.includes("ayesha@example.test"), false);
  assert.equal(serialized.includes("Private address"), false);
  assert.equal(serialized.includes("customerId"), false);
  assert.equal(serialized.includes("bookingId"), false);
});

test("public reviews use safe fallbacks when customer image or booking is missing", () => {
  const reviewId = new ObjectId();
  const customerId = new ObjectId();
  const bookingId = new ObjectId();
  const createdAt = new Date("2026-03-01T08:00:00.000Z");

  const [review] = buildPublicReviews(
    [
      {
        _id: reviewId,
        bookingId,
        customerId,
        rating: 4,
        comment: "Lovely food and attentive service.",
        createdAt,
      },
    ],
    [
      {
        _id: customerId,
        name: "",
        image: "javascript:alert(1)",
      },
    ],
    [],
  );

  assert.equal(review?.customerName, "Feastora guest");
  assert.equal(review?.customerImage, null);
  assert.equal(review?.packageName, null);
});

test("public reviews endpoint returns enriched safe reviews", async () => {
  const publicReview: PublicReview = {
    id: new ObjectId().toString(),
    rating: 5,
    comment: "Every course was beautifully presented.",
    createdAt: new Date("2026-03-10T12:00:00.000Z"),
    customerName: "Nusrat Jahan",
    customerImage: null,
    packageName: "Corporate Lunch Table",
  };
  const reviewApp = express();
  reviewApp.use(express.json());
  reviewApp.use(
    "/api/reviews",
    createReviewsRouter({
      listPublicReviews: async () => [publicReview],
    }),
  );

  await withReviewServer(async (baseURL) => {
    const response = await fetch(baseURL);
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      success: boolean;
      data: PublicReview[];
    };
    assert.equal(body.success, true);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0]?.id, publicReview.id);
    assert.equal(body.data[0]?.customerName, "Nusrat Jahan");
    assert.equal(body.data[0]?.packageName, "Corporate Lunch Table");
    assert.equal(body.data[0]?.rating, 5);
  }, reviewApp);
});
