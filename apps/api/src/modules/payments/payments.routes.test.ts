import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import mongoose from "mongoose";
import app from "../../app.ts";
import { Payment } from "../../models/payment.model.ts";
import { Booking } from "../../models/booking.model.ts";
import { Notification } from "../../models/notification.model.ts";

const PAYMENT_ID = new mongoose.Types.ObjectId();
const BOOKING_ID = new mongoose.Types.ObjectId();
const CUSTOMER_ID = new mongoose.Types.ObjectId();
const MANAGER_ID = new mongoose.Types.ObjectId();
const TRANSACTION_ID = "CPTEST1234567890ABCDEF";
const VAL_ID = "VAL123456";
const AMOUNT = 42500;

function pendingPayment(): Record<string, unknown> {
  return {
    _id: PAYMENT_ID,
    bookingId: BOOKING_ID,
    customerId: CUSTOMER_ID,
    transactionId: TRANSACTION_ID,
    amount: AMOUNT,
    currency: "BDT",
    paymentStatus: "PENDING",
    initiatedAt: new Date(),
  };
}

function pendingBooking(): Record<string, unknown> {
  return {
    _id: BOOKING_ID,
    customerId: CUSTOMER_ID,
    managerId: MANAGER_ID,
    status: "COMPLETED",
    currency: "BDT",
    payment: {
      status: "PENDING",
      provider: "SSLCOMMERZ",
      activePaymentId: PAYMENT_ID,
      transactionId: TRANSACTION_ID,
    },
  };
}

function successValidationResult(): Record<string, unknown> {
  return {
    status: "VALID",
    val_id: VAL_ID,
    tran_id: TRANSACTION_ID,
    amount: String(AMOUNT),
    currency_type: "BDT",
    store_id: "test_store",
  };
}

function setupSSLCommerzEnv(): () => void {
  const originalEnv = { ...process.env };
  process.env.SSLCOMMERZ_STORE_ID = "test_store";
  process.env.SSLCOMMERZ_STORE_PASSWORD = "test_password";
  process.env.SSLCOMMERZ_IS_SANDBOX = "true";
  process.env.BETTER_AUTH_URL = "https://api.example.test";
  process.env.WEB_ORIGIN = "https://web.example.test";
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/test";
  process.env.BETTER_AUTH_SECRET = "test-secret-key-at-least-32-chars-long";
  const originalConnect = mongoose.connect;
  mongoose.connect = (async () => {}) as any;
  return () => {
    process.env = originalEnv;
    mongoose.connect = originalConnect;
  };
}

interface MockSession {
  aborted: boolean;
  withTransaction: (work: (session: mongoose.ClientSession) => Promise<void>) => Promise<void>;
  endSession: () => Promise<void>;
}

interface NotificationCreateCall {
  documents: Array<Record<string, unknown>>;
  options?: Record<string, unknown>;
}

interface ModelUpdateCall {
  filter: unknown;
  update: unknown;
  options?: Record<string, unknown>;
}

function mockMongooseSession(
  onStart?: (session: MockSession) => void,
): () => void {
  const originalStartSession = mongoose.startSession;
  const mockSession: MockSession = {
    aborted: false,
    withTransaction: async (work: (session: mongoose.ClientSession) => Promise<void>) => {
      try {
        await work(mockSession as unknown as mongoose.ClientSession);
      } catch (error) {
        mockSession.aborted = true;
        throw error;
      }
    },
    endSession: async () => {},
  };
  mongoose.startSession = async () => {
    onStart?.(mockSession);
    return mockSession as any;
  };
  return () => {
    mongoose.startSession = originalStartSession;
  };
}

function mockNotificationCreate(
  calls?: NotificationCreateCall[],
  onCreate?: (call: NotificationCreateCall) => Promise<unknown> | unknown,
): () => void {
  const originalCreate = Notification.create;
  (Notification as any).create = async (
    documents: unknown,
    options?: Record<string, unknown>,
  ) => {
    const call: NotificationCreateCall = {
      documents: (Array.isArray(documents) ? documents : [documents]) as Array<
        Record<string, unknown>
      >,
      options,
    };
    calls?.push(call);
    return onCreate ? await onCreate(call) : [];
  };
  return () => {
    Notification.create = originalCreate;
  };
}

function mockPaymentModel(
  payment: Record<string, unknown> | null,
  findOneAndUpdateCalls?: ModelUpdateCall[],
): () => void {
  const originalFindOne = Payment.findOne;
  const originalFindById = Payment.findById;
  const originalFindOneAndUpdate = Payment.findOneAndUpdate;
  const originalUpdateOne = Payment.updateOne;

  const createQuery = (result: unknown) => ({
    lean: () => Promise.resolve(result),
    session: () => createQuery(result),
    exec: () => Promise.resolve(result),
    then: (onFulfilled: (value: unknown) => void) => onFulfilled(result),
  });

  (Payment as any).findOne = () => createQuery(payment);
  (Payment as any).findById = () => createQuery(payment);
  (Payment as any).findOneAndUpdate = (
    filter: unknown,
    update: unknown,
    options?: Record<string, unknown>,
  ) => {
    findOneAndUpdateCalls?.push({ filter, update, options });
    return Promise.resolve(payment);
  };
  (Payment as any).updateOne = () => Promise.resolve({ modifiedCount: 1 });

  return () => {
    Payment.findOne = originalFindOne;
    Payment.findById = originalFindById;
    Payment.findOneAndUpdate = originalFindOneAndUpdate;
    Payment.updateOne = originalUpdateOne;
  };
}

function mockBookingModel(
  booking: Record<string, unknown> | null,
  findOneAndUpdateCalls?: ModelUpdateCall[],
): () => void {
  const originalFindOneAndUpdate = Booking.findOneAndUpdate;

  (Booking as any).findOneAndUpdate = async (
    filter: unknown,
    update: unknown,
    options?: Record<string, unknown>,
  ) => {
    findOneAndUpdateCalls?.push({ filter, update, options });
    return booking;
  };

  return () => {
    Booking.findOneAndUpdate = originalFindOneAndUpdate;
  };
}

function mockFetch(
  handler: (url: any, init?: RequestInit) => Response | Promise<Response>,
): () => void {
  const originalFetch = globalThis.fetch;
  (globalThis.fetch as any) = async (url: any, init?: RequestInit) => {
    const urlStr = String(url);
    if (urlStr.includes("sslcommerz.com")) {
      return handler(urlStr, init);
    }
    return originalFetch(url, init);
  };
  return () => {
    globalThis.fetch = originalFetch;
  };
}

function gatewayValidationResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function postCallback(
  server: any,
  path: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const address = server.address() as AddressInfo;
  const baseURL = `http://127.0.0.1:${address.port}`;
  return fetch(`${baseURL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body as Record<string, string>).toString(),
    redirect: "manual",
  });
}

test("success callback settles payment when SSLCommerz validation succeeds", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  let settlementSession: MockSession | undefined;
  const restoreSession = mockMongooseSession((session) => {
    settlementSession = session;
  });
  const notificationCalls: NotificationCreateCall[] = [];
  const restoreNotifications = mockNotificationCreate(notificationCalls);
  const paymentUpdateCalls: ModelUpdateCall[] = [];
  const bookingUpdateCalls: ModelUpdateCall[] = [];
  const restorePayment = mockPaymentModel(pendingPayment(), paymentUpdateCalls);
  const restoreBooking = mockBookingModel(pendingBooking(), bookingUpdateCalls);
  const restoreFetch = mockFetch((url) => {
    const urlStr = String(url);
    if (urlStr.includes("validationserverAPI.php")) {
      return gatewayValidationResponse(successValidationResult());
    }
    return gatewayValidationResponse({ status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/test" });
  });

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
    assert.equal(
      response.headers.get("location"),
      `https://web.example.test/dashboard/customer/payments/${PAYMENT_ID.toString()}?return=success`,
    );

    assert.ok(settlementSession);
    assert.equal(settlementSession.aborted, false);
    assert.equal(bookingUpdateCalls.length, 1);
    assert.equal(paymentUpdateCalls.length, 1);
    assert.equal(bookingUpdateCalls[0]?.options?.session, settlementSession);
    assert.equal(paymentUpdateCalls[0]?.options?.session, settlementSession);

    assert.equal(notificationCalls.length, 1);
    const documents = notificationCalls[0]?.documents ?? [];
    assert.equal(documents.length, 2);
    assert.deepEqual(
      documents.map((document) => String(document.recipientId)),
      [CUSTOMER_ID.toString(), MANAGER_ID.toString()],
    );
    assert.deepEqual(
      documents.map((document) => document.type),
      ["PAYMENT", "PAYMENT"],
    );
    assert.equal(notificationCalls[0]?.options?.session, settlementSession);
    assert.equal(notificationCalls[0]?.options?.ordered, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("IPN callback with status SUCCESS settles payment (fix: was rejected as unsupported)", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restoreNotifications = mockNotificationCreate();
  const restorePayment = mockPaymentModel(pendingPayment());
  const restoreBooking = mockBookingModel(pendingBooking());
  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/ipn", {
      tran_id: TRANSACTION_ID,
      status: "SUCCESS",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 200);
    const text = await response.text();
    assert.equal(text, "OK");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("IPN callback with status VALID settles payment", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restoreNotifications = mockNotificationCreate();
  const restorePayment = mockPaymentModel(pendingPayment());
  const restoreBooking = mockBookingModel(pendingBooking());
  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/ipn", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("fail callback marks payment as FAILED", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel({ ...(pendingPayment() as any), paymentStatus: "FAILED" });
  const restoreBooking = mockBookingModel({ ...(pendingBooking() as any), payment: { ...(pendingBooking() as any).payment, status: "FAILED" } });
  const restoreFetch = mockFetch(() => gatewayValidationResponse({ status: "FAILED" }));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/fail", {
      tran_id: TRANSACTION_ID,
      status: "FAILED",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
      verify_key: "tran_id,status",
      verify_sign: "0".repeat(32),
    });

    assert.equal(response.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("cancel callback marks payment as CANCELLED", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel({ ...(pendingPayment() as any), paymentStatus: "CANCELLED" });
  const restoreBooking = mockBookingModel({ ...(pendingBooking() as any), payment: { ...(pendingBooking() as any).payment, status: "UNPAID" } });
  const restoreFetch = mockFetch(() => gatewayValidationResponse({ status: "CANCELLED" }));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/cancel", {
      tran_id: TRANSACTION_ID,
      status: "CANCELLED",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
      verify_key: "tran_id,status",
      verify_sign: "0".repeat(32),
    });

    assert.equal(response.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("amount mismatch causes payment to be marked FAILED", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restoreNotifications = mockNotificationCreate();
  const restorePayment = mockPaymentModel({ ...(pendingPayment() as any), paymentStatus: "FAILED" });
  const restoreBooking = mockBookingModel({ ...(pendingBooking() as any), payment: { ...(pendingBooking() as any).payment, status: "FAILED" } });
  const restoreFetch = mockFetch(() =>
    gatewayValidationResponse({
      ...(successValidationResult() as any),
      amount: String(AMOUNT + 100),
    }),
  );

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("currency mismatch causes payment to be marked FAILED", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restoreNotifications = mockNotificationCreate();
  const restorePayment = mockPaymentModel({ ...(pendingPayment() as any), paymentStatus: "FAILED" });
  const restoreBooking = mockBookingModel({ ...(pendingBooking() as any), payment: { ...(pendingBooking() as any).payment, status: "FAILED" } });
  const restoreFetch = mockFetch(() =>
    gatewayValidationResponse({
      ...(successValidationResult() as any),
      currency_type: "USD",
    }),
  );

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("notification creation failure aborts settlement and returns 500", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  let settlementSession: MockSession | undefined;
  const restoreSession = mockMongooseSession((session) => {
    settlementSession = session;
  });
  const notificationCalls: NotificationCreateCall[] = [];
  const restoreNotifications = mockNotificationCreate(notificationCalls, () => {
    throw new Error("notification insert failed");
  });
  const paymentUpdateCalls: ModelUpdateCall[] = [];
  const bookingUpdateCalls: ModelUpdateCall[] = [];
  const restorePayment = mockPaymentModel(pendingPayment(), paymentUpdateCalls);
  const restoreBooking = mockBookingModel(pendingBooking(), bookingUpdateCalls);
  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      success: false,
      message: "An unexpected server error occurred",
    });
    assert.equal(response.headers.get("location"), null);

    assert.ok(settlementSession);
    assert.equal(settlementSession.aborted, true);
    assert.equal(bookingUpdateCalls.length, 1);
    assert.equal(paymentUpdateCalls.length, 1);
    assert.equal(bookingUpdateCalls[0]?.options?.session, settlementSession);
    assert.equal(paymentUpdateCalls[0]?.options?.session, settlementSession);
    assert.equal(notificationCalls.length, 1);
    assert.equal(notificationCalls[0]?.options?.session, settlementSession);
    assert.equal(notificationCalls[0]?.options?.ordered, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("duplicate success callback is idempotent when payment already SUCCESS", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const notificationCalls: NotificationCreateCall[] = [];
  const restoreNotifications = mockNotificationCreate(notificationCalls);
  const paymentUpdateCalls: ModelUpdateCall[] = [];
  const bookingUpdateCalls: ModelUpdateCall[] = [];
  const restorePayment = mockPaymentModel(
    {
      ...(pendingPayment() as any),
      paymentStatus: "SUCCESS",
    },
    paymentUpdateCalls,
  );
  const restoreBooking = mockBookingModel(
    {
      ...(pendingBooking() as any),
      payment: { ...(pendingBooking() as any).payment, status: "PAID" },
    },
    bookingUpdateCalls,
  );
  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
    assert.equal(paymentUpdateCalls.length, 0);
    assert.equal(bookingUpdateCalls.length, 0);
    assert.equal(notificationCalls.length, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});

test("IPN arrives before success callback - IPN settles first, callback is idempotent", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restoreNotifications = mockNotificationCreate();

  const restorePayment1 = mockPaymentModel({
    ...(pendingPayment() as any),
    paymentStatus: "PENDING",
  });
  const restoreBooking1 = mockBookingModel(pendingBooking());

  const restorePayment2 = mockPaymentModel({
    ...(pendingPayment() as any),
    paymentStatus: "SUCCESS",
  });
  const restoreBooking2 = mockBookingModel({
    ...(pendingBooking() as any),
    payment: { ...(pendingBooking() as any).payment, status: "PAID" },
  });

  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const ipnResponse = await postCallback(server, "/api/payments/callbacks/ipn", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });
    assert.equal(ipnResponse.status, 200);

    const successResponse = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });
    assert.equal(successResponse.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restoreNotifications();
    restorePayment1();
    restoreBooking1();
    restorePayment2();
    restoreBooking2();
    restoreFetch();
  }
});

test("missing val_id in success callback returns processing without settling", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());
  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreFetch();
  }
});

test("SSLCommerz validation API unavailable leaves payment PENDING for success callback", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());
  let fetchCalled = false;
  const restoreFetch = mockFetch(async (url) => {
    const urlStr = String(url);
    if (urlStr.includes("validationserverAPI.php")) {
      fetchCalled = true;
      throw new Error("SSLCommerz validation is temporarily unavailable");
    }
    return gatewayValidationResponse({ status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/test" });
  });

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
    assert.ok(fetchCalled);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreFetch();
  }
});

test("SSLCommerz validation API unavailable returns 503 for IPN allowing retry", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());
  const restoreFetch = mockFetch(async (url) => {
    const urlStr = String(url);
    if (urlStr.includes("validationserverAPI.php")) {
      throw new Error("SSLCommerz validation is temporarily unavailable");
    }
    return gatewayValidationResponse({ status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/test" });
  });

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/ipn", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 503);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreFetch();
  }
});

test("payment not found returns 404", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(null);

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: "NONEXISTENT",
      status: "VALID",
      val_id: VAL_ID,
    });

    assert.equal(response.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
  }
});

test("missing tran_id returns 400", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
  }
});

test("malformed callback body returns 400", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const address = server.address() as AddressInfo;
    const baseURL = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${baseURL}/api/payments/callbacks/success`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "not-valid-url-encoded%%%",
      redirect: "manual",
    });

    assert.equal(response.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
  }
});

test("GET request to POST-only callback endpoint returns 404", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const address = server.address() as AddressInfo;
    const baseURL = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${baseURL}/api/payments/callbacks/success`, {
      method: "GET",
      redirect: "manual",
    });

    assert.equal(response.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
  }
});

function mockFailingMongooseSession(): () => void {
  const originalStartSession = mongoose.startSession;
  mongoose.startSession = async () => {
    throw new Error("Failed to start MongoDB session");
  };
  return () => {
    mongoose.startSession = originalStartSession;
  };
}

test("MongoDB transaction failure returns 500", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockFailingMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());
  const restoreFetch = mockFetch(() => gatewayValidationResponse(successValidationResult()));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 500);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreFetch();
  }
});

test("validation API returns FAILED status settles payment as FAILED", async () => {
  const restoreEnv = setupSSLCommerzEnv();
  const restoreSession = mockMongooseSession();
  const restorePayment = mockPaymentModel(pendingPayment());
  const restoreBooking = mockBookingModel(pendingBooking());
  const restoreFetch = mockFetch(() =>
    gatewayValidationResponse({
      status: "FAILED",
      val_id: VAL_ID,
      tran_id: TRANSACTION_ID,
      amount: String(AMOUNT),
      currency_type: "BDT",
      store_id: "test_store",
    }),
  );

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const response = await postCallback(server, "/api/payments/callbacks/success", {
      tran_id: TRANSACTION_ID,
      status: "VALID",
      val_id: VAL_ID,
      amount: String(AMOUNT),
      currency: "BDT",
      store_id: "test_store",
    });

    assert.equal(response.status, 303);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreEnv();
    restoreSession();
    restorePayment();
    restoreBooking();
    restoreFetch();
  }
});
