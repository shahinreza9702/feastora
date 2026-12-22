import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import mongoose from "mongoose";
import { Booking } from "../../models/booking.model.ts";
import { Notification } from "../../models/notification.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { createAdminPaymentsRouter } from "./payments.routes.ts";
import {
  bookingEligibilityForReconciliation,
  buildDuePaymentFilter,
  calculateRetryDelayMs,
  loadReconciliationConfig,
  PaymentReconciliationService,
  type ReconciliationConfig,
  type ReconciliationGatewayClient,
  type ReconciliationRunSummary,
} from "./payment-reconciliation.ts";
import {
  MongoReconciliationLock,
  PaymentReconciliationScheduler,
  type ReconciliationLock,
} from "./payment-reconciliation.scheduler.ts";
import { settlePayment } from "./payment-settlement.service.ts";
import type { GatewayValidationResult } from "./payment-workflow.ts";
import {
  loadSSLCommerzSettings,
  SSLCommerzClient,
  SSLCommerzError,
  type SSLCommerzSettings,
} from "./sslcommerz.service.ts";

type Doc = Record<string, any>;
type QueryParams = Record<string, unknown>;

interface FakeStore {
  payments: Doc[];
  bookings: Doc[];
}

interface MockSessionRecord {
  aborted: boolean;
  ended: boolean;
}

interface NotificationCall {
  documents: Doc[];
  options?: Record<string, unknown>;
}

interface FakeModelMocks {
  notifications: NotificationCall[];
  sessions: MockSessionRecord[];
  restore: () => void;
}

const STORE_ID = "synthetic-test-store";
const STORE_PASSWORD = "synthetic-test-password";
const CUSTOMER_ID = new mongoose.Types.ObjectId();
const MANAGER_ID = new mongoose.Types.ObjectId();
const OTHER_ID = new mongoose.Types.ObjectId();
const TRANSACTION_ID = "CPTEST1234567890ABCDEF";
const VALIDATION_ID = "VAL-TEST-123";
const AMOUNT = 1250;
const START_TIME = new Date("2026-01-01T00:00:00.000Z");

function createSettings(): SSLCommerzSettings {
  const settings = loadSSLCommerzSettings({
    SSLCOMMERZ_STORE_ID: STORE_ID,
    SSLCOMMERZ_STORE_PASSWORD: STORE_PASSWORD,
    SSLCOMMERZ_IS_SANDBOX: "true",
    BETTER_AUTH_URL: "https://api.example.test",
    WEB_ORIGIN: "https://web.example.test",
  });
  assert.ok(settings);
  return settings;
}

function createConfig(
  overrides: Partial<ReconciliationConfig> = {},
): ReconciliationConfig {
  return {
    enabled: true,
    intervalMs: 1_000,
    batchSize: 10,
    maxAttempts: 3,
    retryBaseDelayMs: 60_000,
    retryMaxDelayMs: 120_000,
    leaseMs: 120_000,
    ...overrides,
  };
}

function isObjectIdLike(value: unknown): boolean {
  return (
    value instanceof mongoose.Types.ObjectId ||
    (typeof value === "object" &&
      value !== null &&
      (value as { _bsontype?: string })._bsontype === "ObjectId")
  );
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as T;
  }
  if (value instanceof Date) {
    return new Date(value.getTime()) as T;
  }
  if (isObjectIdLike(value)) {
    return new mongoose.Types.ObjectId(String(value)) as T;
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

function getPath(doc: Doc, path: string): unknown {
  let current: unknown = doc;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Doc)[part];
  }
  return current;
}

function setPath(doc: Doc, path: string, value: unknown): void {
  const parts = path.split(".");
  let current = doc;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index] as string;
    const next = current[part];
    if (next === null || typeof next !== "object") {
      current[part] = {};
    }
    current = current[part] as Doc;
  }
  current[parts[parts.length - 1] as string] = cloneValue(value);
}

function unsetPath(doc: Doc, path: string): void {
  const parts = path.split(".");
  let current = doc;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index] as string;
    const next = current[part];
    if (next === null || typeof next !== "object") return;
    current = next as Doc;
  }
  delete current[parts[parts.length - 1] as string];
}

function equalValue(actual: unknown, expected: unknown): boolean {
  if (expected === null) return actual === null || actual === undefined;
  if (actual === null || actual === undefined) return false;
  if (isObjectIdLike(actual) || isObjectIdLike(expected)) {
    return String(actual) === String(expected);
  }
  if (actual instanceof Date || expected instanceof Date) {
    return (
      actual instanceof Date &&
      expected instanceof Date &&
      actual.getTime() === expected.getTime()
    );
  }
  return actual === expected;
}

function compareBounds(
  actual: unknown,
  bound: unknown,
  operator: "<" | "<=",
): boolean {
  if (
    actual === null ||
    actual === undefined ||
    bound === null ||
    bound === undefined
  ) {
    return false;
  }
  if (actual instanceof Date && bound instanceof Date) {
    return operator === "<"
      ? actual.getTime() < bound.getTime()
      : actual.getTime() <= bound.getTime();
  }
  const left = actual as number | string;
  const right = bound as number | string;
  return operator === "<" ? left < right : left <= right;
}

function matchesFilter(doc: Doc, filter: QueryParams): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === "$and") {
      if (
        !(condition as QueryParams[]).every((item) => matchesFilter(doc, item))
      ) {
        return false;
      }
      continue;
    }
    if (key === "$or") {
      if (
        !(condition as QueryParams[]).some((item) => matchesFilter(doc, item))
      ) {
        return false;
      }
      continue;
    }
    const actual = getPath(doc, key);
    if (
      condition === null ||
      condition instanceof Date ||
      isObjectIdLike(condition) ||
      typeof condition !== "object" ||
      Array.isArray(condition)
    ) {
      if (!equalValue(actual, condition)) return false;
      continue;
    }
    const operators = condition as QueryParams;
    const hasOperator = Object.keys(operators).some((name) =>
      name.startsWith("$"),
    );
    if (!hasOperator) {
      if (!equalValue(actual, condition)) return false;
      continue;
    }
    if ("$in" in operators) {
      const list = operators.$in as unknown[];
      if (!list.some((item) => equalValue(actual, item))) return false;
    }
    if ("$exists" in operators) {
      const exists = actual !== undefined;
      if (exists !== Boolean(operators.$exists)) return false;
    }
    if ("$lt" in operators) {
      if (!compareBounds(actual, operators.$lt, "<")) return false;
    }
    if ("$lte" in operators) {
      if (!compareBounds(actual, operators.$lte, "<=")) return false;
    }
  }
  return true;
}

function applyUpdate(doc: Doc, update: QueryParams): Doc {
  const next = cloneValue(doc);
  const setValues = update.$set as QueryParams | undefined;
  if (setValues) {
    for (const [key, value] of Object.entries(setValues)) {
      setPath(next, key, value);
    }
  }
  const unsetValues = update.$unset as QueryParams | undefined;
  if (unsetValues) {
    for (const key of Object.keys(unsetValues)) {
      unsetPath(next, key);
    }
  }
  const increments = update.$inc as QueryParams | undefined;
  if (increments) {
    for (const [key, value] of Object.entries(increments)) {
      const current = getPath(next, key);
      setPath(next, key, (typeof current === "number" ? current : 0) + Number(value));
    }
  }
  return next;
}

function createQuery<T>(getValue: () => T): any {
  const resolve = () => Promise.resolve().then(() => cloneValue(getValue()));
  const query: any = {
    lean: () => resolve(),
    session: () => query,
    select: () => query,
    sort: () => query,
    then: (onFulfilled?: unknown, onRejected?: unknown) =>
      resolve().then(onFulfilled as never, onRejected as never),
    catch: (onRejected?: unknown) => resolve().catch(onRejected as never),
    finally: (onFinally?: unknown) => resolve().finally(onFinally as never),
  };
  return query;
}

function createFindQuery(getDocs: () => Doc[]): any {
  let limitValue: number | undefined;
  let skipValue = 0;
  const resolve = () =>
    Promise.resolve().then(() => {
      let docs = getDocs().map((doc) => cloneValue(doc));
      if (skipValue > 0) docs = docs.slice(skipValue);
      if (limitValue !== undefined) docs = docs.slice(0, limitValue);
      return docs;
    });
  const query: any = {
    sort: () => query,
    select: () => query,
    session: () => query,
    skip: (value: number) => {
      skipValue = value;
      return query;
    },
    limit: (value: number) => {
      limitValue = value;
      return query;
    },
    lean: () => resolve(),
    then: (onFulfilled?: unknown, onRejected?: unknown) =>
      resolve().then(onFulfilled as never, onRejected as never),
    catch: (onRejected?: unknown) => resolve().catch(onRejected as never),
    finally: (onFinally?: unknown) => resolve().finally(onFinally as never),
  };
  return query;
}

function snapshotStore(store: FakeStore): FakeStore {
  return cloneValue(store);
}

function restoreStore(store: FakeStore, snapshot: FakeStore): void {
  store.payments = cloneValue(snapshot.payments);
  store.bookings = cloneValue(snapshot.bookings);
}

function installFakeModels(
  store: FakeStore,
  options: {
    notificationFailure?: () => Error | undefined;
    existingNotifications?: Doc[];
  } = {},
): FakeModelMocks {
  const original = {
    paymentFind: Payment.find,
    paymentFindOne: Payment.findOne,
    paymentFindById: Payment.findById,
    paymentFindOneAndUpdate: Payment.findOneAndUpdate,
    paymentUpdateOne: Payment.updateOne,
    paymentCountDocuments: Payment.countDocuments,
    bookingFind: Booking.find,
    bookingFindById: Booking.findById,
    bookingFindOneAndUpdate: Booking.findOneAndUpdate,
    notificationCreate: Notification.create,
    notificationFind: Notification.find,
    startSession: mongoose.startSession,
  };
  const notifications: NotificationCall[] = [];
  const notificationDocuments: Doc[] = cloneValue(
    options.existingNotifications ?? [],
  );
  const sessions: MockSessionRecord[] = [];

  (Payment as any).find = (filter: QueryParams = {}) =>
    createFindQuery(() =>
      store.payments.filter((payment) => matchesFilter(payment, filter)),
    );
  (Payment as any).findOne = (filter: QueryParams = {}) =>
    createQuery(
      () =>
        store.payments.find((payment) => matchesFilter(payment, filter)) ??
        null,
    );
  (Payment as any).findById = (id: unknown) =>
    createQuery(
      () => store.payments.find((payment) => equalValue(payment._id, id)) ?? null,
    );
  (Payment as any).findOneAndUpdate = (
    filter: QueryParams,
    update: QueryParams,
  ) => {
    const index = store.payments.findIndex((payment) =>
      matchesFilter(payment, filter),
    );
    if (index < 0) return createQuery(() => null);
    const updated = applyUpdate(store.payments[index] as Doc, update);
    store.payments[index] = updated;
    return createQuery(() => updated);
  };
  (Payment as any).updateOne = async (
    filter: QueryParams,
    update: QueryParams,
  ) => {
    const index = store.payments.findIndex((payment) =>
      matchesFilter(payment, filter),
    );
    if (index < 0) return { modifiedCount: 0 };
    store.payments[index] = applyUpdate(store.payments[index] as Doc, update);
    return { modifiedCount: 1 };
  };
  (Payment as any).countDocuments = async (filter: QueryParams = {}) =>
    store.payments.filter((payment) => matchesFilter(payment, filter)).length;

  (Booking as any).find = (filter: QueryParams = {}) =>
    createFindQuery(() =>
      store.bookings.filter((booking) => matchesFilter(booking, filter)),
    );
  (Booking as any).findById = (id: unknown) =>
    createQuery(
      () => store.bookings.find((booking) => equalValue(booking._id, id)) ?? null,
    );
  (Booking as any).findOneAndUpdate = async (
    filter: QueryParams,
    update: QueryParams,
  ) => {
    const index = store.bookings.findIndex((booking) =>
      matchesFilter(booking, filter),
    );
    if (index < 0) return null;
    const updated = applyUpdate(store.bookings[index] as Doc, update);
    store.bookings[index] = updated;
    return cloneValue(updated);
  };

  (Notification as any).find = (filter: QueryParams = {}) =>
    createFindQuery(() =>
      notificationDocuments.filter((notification) =>
        matchesFilter(notification, filter),
      ),
    );
  (Notification as any).create = async (
    documents: unknown,
    notificationOptions?: Record<string, unknown>,
  ) => {
    const createdDocuments = (
      Array.isArray(documents) ? documents : [documents]
    ) as Doc[];
    notifications.push({
      documents: createdDocuments,
      options: notificationOptions,
    });
    const failure = options.notificationFailure?.();
    if (failure) throw failure;
    for (const document of createdDocuments) {
      notificationDocuments.push({
        _id: new mongoose.Types.ObjectId(),
        ...cloneValue(document),
      });
    }
    return createdDocuments;
  };

  (mongoose as any).startSession = async () => {
    const snapshot = snapshotStore(store);
    const notificationSnapshot = cloneValue(notificationDocuments);
    const record: MockSessionRecord = { aborted: false, ended: false };
    sessions.push(record);
    const session: any = {
      withTransaction: async (work: (session: any) => Promise<void>) => {
        try {
          await work(session);
        } catch (error) {
          record.aborted = true;
          restoreStore(store, snapshot);
          notificationDocuments.length = 0;
          notificationDocuments.push(...cloneValue(notificationSnapshot));
          throw error;
        }
      },
      endSession: async () => {
        record.ended = true;
      },
    };
    return session;
  };

  return {
    notifications,
    sessions,
    restore: () => {
      (Payment as any).find = original.paymentFind;
      (Payment as any).findOne = original.paymentFindOne;
      (Payment as any).findById = original.paymentFindById;
      (Payment as any).findOneAndUpdate = original.paymentFindOneAndUpdate;
      (Payment as any).updateOne = original.paymentUpdateOne;
      (Payment as any).countDocuments = original.paymentCountDocuments;
      (Booking as any).find = original.bookingFind;
      (Booking as any).findById = original.bookingFindById;
      (Booking as any).findOneAndUpdate = original.bookingFindOneAndUpdate;
      (Notification as any).create = original.notificationCreate;
      (Notification as any).find = original.notificationFind;
      mongoose.startSession = original.startSession;
    },
  };
}

function createFixture(options: { payment?: Doc; booking?: Doc } = {}): {
  store: FakeStore;
  payment: Doc;
  booking: Doc;
} {
  const paymentId = new mongoose.Types.ObjectId();
  const bookingId = new mongoose.Types.ObjectId();
  const payment: Doc = {
    _id: paymentId,
    bookingId,
    customerId: CUSTOMER_ID,
    transactionId: TRANSACTION_ID,
    provider: "SSLCOMMERZ",
    amount: AMOUNT,
    currency: "BDT",
    paymentStatus: "PENDING",
    gatewayStatus: "",
    gatewayValidationId: VALIDATION_ID,
    gatewayTransactionId: "",
    failureReason: "",
    reconciliationStatus: "NOT_STARTED",
    reconciliationAttempts: 0,
    initiatedAt: new Date(START_TIME),
    createdAt: new Date(START_TIME),
    ...options.payment,
  };
  const defaultBookingPayment: Doc = {
    status: "PENDING",
    provider: "SSLCOMMERZ",
    paymentId,
    activePaymentId: paymentId,
    transactionId: TRANSACTION_ID,
  };
  const booking: Doc = {
    _id: bookingId,
    bookingReference: "BK-RECON-TEST-1",
    customerId: CUSTOMER_ID,
    managerId: MANAGER_ID,
    status: "COMPLETED",
    currency: "BDT",
    totalAmount: AMOUNT,
    ...options.booking,
    payment: {
      ...defaultBookingPayment,
      ...(options.booking?.payment as Doc | undefined),
    },
  };
  return {
    store: { payments: [payment], bookings: [booking] },
    payment,
    booking,
  };
}

function validGatewayResult(
  overrides: Partial<GatewayValidationResult> = {},
): GatewayValidationResult {
  return {
    status: "VALID",
    val_id: VALIDATION_ID,
    tran_id: TRANSACTION_ID,
    amount: String(AMOUNT),
    currency_type: "BDT",
    store_id: STORE_ID,
    bank_tran_id: "BANK-TEST-123",
    ...overrides,
  };
}

function createMockClient(
  overrides: Partial<ReconciliationGatewayClient> = {},
): ReconciliationGatewayClient {
  return {
    validateTransaction:
      overrides.validateTransaction ??
      (async () => validGatewayResult()),
    queryTransactionByTransactionId:
      overrides.queryTransactionByTransactionId ??
      (async () => {
        throw new Error("Unexpected transaction query");
      }),
  };
}

test("valid gateway-confirmed payment settles atomically with notifications", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  let validationCall: string | undefined;
  const client = createMockClient({
    validateTransaction: async (valId) => {
      validationCall = valId;
      return validGatewayResult();
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "SETTLED");
    assert.equal(validationCall, VALIDATION_ID);
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.paymentStatus, "SUCCESS");
    assert.equal(payment.gatewayValidationId, VALIDATION_ID);
    assert.equal(payment.gatewayTransactionId, "BANK-TEST-123");
    assert.equal(payment.gatewayStatus, "VALID");
    assert.equal(payment.failureReason, "");
    assert.equal(payment.reconciliationStatus, "RESOLVED");
    assert.equal(payment.reconciliationAttempts, 1);
    assert.equal(payment.reconciliationFailureReason, "");
    assert.equal(payment.nextReconciliationAt, undefined);
    const booking = fixture.store.bookings[0] as Doc;
    assert.equal((booking.payment as Doc).status, "PAID");
    assert.ok((booking.payment as Doc).paidAt instanceof Date);
    assert.equal(models.notifications.length, 1);
    assert.equal(models.notifications[0]?.documents.length, 2);
    assert.equal(models.notifications[0]?.options?.ordered, true);
    assert.equal(models.sessions.length, 1);
    assert.equal(models.sessions[0]?.aborted, false);
    assert.equal(models.sessions[0]?.ended, true);
  } finally {
    models.restore();
  }
});

test("missing val_id uses transaction query and still requires validation before settling", async () => {
  const fixture = createFixture({
    payment: { gatewayValidationId: "" },
  });
  const models = installFakeModels(fixture.store);
  const calls: string[] = [];
  const client = createMockClient({
    queryTransactionByTransactionId: async (transactionId) => {
      calls.push(`query:${transactionId}`);
      return {
        APIConnect: "DONE",
        no_of_trans_found: 1,
        element: [
          {
            status: "VALID",
            val_id: "VAL-FROM-QUERY",
            tran_id: TRANSACTION_ID,
            amount: String(AMOUNT),
            currency_type: "BDT",
            store_id: STORE_ID,
          },
        ],
      };
    },
    validateTransaction: async (valId) => {
      calls.push(`validate:${valId}`);
      return validGatewayResult({ val_id: "VAL-FROM-QUERY" });
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "SETTLED");
    assert.deepEqual(calls, [
      `query:${TRANSACTION_ID}`,
      "validate:VAL-FROM-QUERY",
    ]);
    assert.equal(
      (fixture.store.payments[0] as Doc).gatewayValidationId,
      "VAL-FROM-QUERY",
    );
  } finally {
    models.restore();
  }
});

test("transaction query alone never settles a payment when validation fails", async () => {
  const fixture = createFixture({
    payment: { gatewayValidationId: "" },
  });
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    queryTransactionByTransactionId: async () => ({
      APIConnect: "DONE",
      no_of_trans_found: 1,
      element: [
        {
          status: "VALID",
          val_id: "VAL-FROM-QUERY",
          tran_id: TRANSACTION_ID,
          amount: String(AMOUNT),
          currency_type: "BDT",
          store_id: STORE_ID,
        },
      ],
    }),
    validateTransaction: async () =>
      validGatewayResult({ val_id: "VAL-FROM-QUERY", status: "FAILED" }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway reports transaction as FAILED");
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
    assert.equal((fixture.store.bookings[0] as Doc).payment.status, "PENDING");
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("gateway amount mismatch keeps the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () =>
      validGatewayResult({ amount: String(AMOUNT - 1) }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway amount did not match");
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.paymentStatus, "PENDING");
    assert.equal(payment.reconciliationStatus, "UNRESOLVED");
    assert.equal(payment.reconciliationFailureReason, "Gateway amount did not match");
    assert.equal(
      (payment.nextReconciliationAt as Date).getTime(),
      START_TIME.getTime() + 60_000,
    );
    assert.equal((fixture.store.bookings[0] as Doc).payment.status, "PENDING");
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("gateway currency mismatch keeps the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () =>
      validGatewayResult({ currency_type: "USD" }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway currency did not match");
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("gateway transaction ID mismatch keeps the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () =>
      validGatewayResult({ tran_id: "CPDIFFERENTTRANSACTION" }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway transaction ID did not match");
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("gateway validation ID mismatch keeps the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () =>
      validGatewayResult({ val_id: "VAL-DIFFERENT" }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway validation ID did not match");
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
  } finally {
    models.restore();
  }
});

test("invalid gateway status keeps the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () =>
      validGatewayResult({ status: "FAILED" }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway reports transaction as FAILED");
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("missing validation data keeps the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () => {
      const result = validGatewayResult();
      delete result.val_id;
      return result;
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Gateway validation response was incomplete");
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("gateway timeout keeps the payment unresolved with a safe reason", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const fetchMock: typeof fetch = async () => {
    throw new DOMException("The operation was aborted.", "TimeoutError");
  };
  const client = new SSLCommerzClient(createSettings(), fetchMock);
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(
      result.reason,
      "SSLCommerz validation is temporarily unavailable",
    );
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.paymentStatus, "PENDING");
    assert.equal(payment.reconciliationStatus, "UNRESOLVED");
    assert.equal(payment.reconciliationFailureReason?.length, result.reason.length);
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("gateway error keeps the payment unresolved without exposing credentials", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  let requestedURL: URL | undefined;
  const fetchMock: typeof fetch = async (input) => {
    requestedURL = input instanceof URL ? input : new URL(String(input));
    return new Response(JSON.stringify({ status: "FAILED" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  };
  const client = new SSLCommerzClient(createSettings(), fetchMock);
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(
      result.reason,
      "SSLCommerz validation could not be completed",
    );
    assert.equal(requestedURL?.searchParams.get("store_id"), STORE_ID);
    assert.equal(
      (fixture.store.payments[0] as Doc).paymentStatus,
      "PENDING",
    );
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes(STORE_PASSWORD), false);
    assert.equal(serialized.includes("store_passwd"), false);
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("duplicate settlement is idempotent and does not duplicate notifications", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);

  try {
    const first = await settlePayment(fixture.payment._id, "SUCCESS", {
      validationStatus: "VALID",
      validationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-TEST-123",
      processedAt: new Date(START_TIME),
    });
    const second = await settlePayment(fixture.payment._id, "SUCCESS", {
      validationStatus: "VALID",
      validationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-TEST-123",
      processedAt: new Date(START_TIME),
    });

    assert.equal(first, "SUCCESS");
    assert.equal(second, "SUCCESS");
    assert.equal(models.notifications.length, 1);
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "SUCCESS");
    assert.equal((fixture.store.bookings[0] as Doc).payment.status, "PAID");
  } finally {
    models.restore();
  }
});

test("duplicate reconciliation attempts skip an already-settled payment", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client: createMockClient(),
    now: () => new Date(START_TIME),
  });

  try {
    const first = await service.reconcilePayment(fixture.payment._id);
    const second = await service.reconcilePayment(fixture.payment._id);

    assert.equal(first.status, "SETTLED");
    assert.equal(second.status, "SKIPPED");
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.reconciliationAttempts, 1);
    assert.equal(payment.paymentStatus, "SUCCESS");
    assert.equal(models.notifications.length, 1);
  } finally {
    models.restore();
  }
});

test("already-successful payments are excluded from reconciliation batches", async () => {
  const pendingFixture = createFixture();
  const paidFixture = createFixture({
    payment: { paymentStatus: "SUCCESS" },
    booking: { payment: { status: "PAID" } },
  });
  const store: FakeStore = {
    payments: [
      ...paidFixture.store.payments,
      ...pendingFixture.store.payments,
    ],
    bookings: [
      ...paidFixture.store.bookings,
      ...pendingFixture.store.bookings,
    ],
  };
  const models = installFakeModels(store);
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client: createMockClient(),
    now: () => new Date(START_TIME),
  });

  try {
    const summary = await service.runBatch();

    assert.equal(summary.scanned, 1);
    assert.equal(summary.settled, 1);
    const paidPayment = store.payments.find(
      (payment) => payment._id.toString() === paidFixture.payment._id.toString(),
    ) as Doc;
    assert.equal(paidPayment.paymentStatus, "SUCCESS");
    assert.equal(paidPayment.reconciliationAttempts, 0);
    assert.equal(paidPayment.reconciliationStatus, "NOT_STARTED");
    assert.equal(models.notifications.length, 1);
  } finally {
    models.restore();
  }
});

test("concurrent reconciliation attempts claim a payment only once", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  let validationCalls = 0;
  let resolveValidation: ((value: GatewayValidationResult) => void) | undefined;
  let notifyValidationStarted: (() => void) | undefined;
  const validationStarted = new Promise<void>((resolve) => {
    notifyValidationStarted = resolve;
  });
  const client = createMockClient({
    validateTransaction: () => {
      validationCalls += 1;
      const pending = new Promise<GatewayValidationResult>((resolve) => {
        resolveValidation = resolve;
      });
      notifyValidationStarted?.();
      return pending;
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const firstPromise = service.reconcilePayment(fixture.payment._id);
    await validationStarted;
    const second = await service.reconcilePayment(fixture.payment._id);
    assert.equal(second.status, "SKIPPED");
    resolveValidation?.(validGatewayResult());
    const first = await firstPromise;

    assert.equal(first.status, "SETTLED");
    assert.equal(validationCalls, 1);
    assert.equal((fixture.store.payments[0] as Doc).reconciliationAttempts, 1);
    assert.equal(models.notifications.length, 1);
  } finally {
    models.restore();
  }
});

test("notification failure rolls back settlement and leaves the payment unresolved", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store, {
    notificationFailure: () => new Error("notification insert failed"),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client: createMockClient(),
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Payment settlement could not be completed");
    assert.equal(models.sessions.length, 1);
    assert.equal(models.sessions[0]?.aborted, true);
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.paymentStatus, "PENDING");
    assert.equal(payment.reconciliationStatus, "UNRESOLVED");
    assert.equal(payment.reconciliationAttempts, 1);
    assert.equal(
      payment.reconciliationFailureReason,
      "Payment settlement could not be completed",
    );
    const booking = fixture.store.bookings[0] as Doc;
    assert.equal((booking.payment as Doc).status, "PENDING");
    assert.equal((booking.payment as Doc).paidAt, undefined);
  } finally {
    models.restore();
  }
});

test("ineligible bookings and mismatched ownership cannot be paid", async () => {
  const fixture = createFixture({
    booking: { status: "CONFIRMED" },
  });
  const models = installFakeModels(fixture.store);
  let gatewayCalls = 0;
  const client = createMockClient({
    validateTransaction: async () => {
      gatewayCalls += 1;
      return validGatewayResult();
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.reconcilePayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(result.reason, "Booking is not completed");
    assert.equal(gatewayCalls, 0);
    assert.equal((fixture.store.payments[0] as Doc).paymentStatus, "PENDING");
    assert.equal((fixture.store.bookings[0] as Doc).payment.status, "PENDING");
    assert.equal(models.notifications.length, 0);

    const payment = fixture.payment as unknown as Parameters<
      typeof bookingEligibilityForReconciliation
    >[0];
    const booking = fixture.booking;
    assert.equal(
      (
        bookingEligibilityForReconciliation(payment, {
          ...booking,
          customerId: OTHER_ID,
        }) as { ok: boolean; reason?: string }
      ).ok,
      false,
    );
    assert.equal(
      (
        bookingEligibilityForReconciliation(payment, {
          ...booking,
          status: "COMPLETED",
          payment: { ...(booking.payment as Doc), status: "PAID" },
        }) as { ok: boolean }
      ).ok,
      false,
    );
    assert.equal(
      (
        bookingEligibilityForReconciliation(payment, {
          ...booking,
          status: "COMPLETED",
          payment: {
            ...(booking.payment as Doc),
            activePaymentId: new mongoose.Types.ObjectId(),
          },
        }) as { ok: boolean }
      ).ok,
      false,
    );
  } finally {
    models.restore();
  }
});

test("retry limits and exponential backoff mark a payment exhausted", async () => {
  const fixture = createFixture();
  const models = installFakeModels(fixture.store);
  let current = new Date(START_TIME);
  const client = createMockClient({
    validateTransaction: async () => {
      throw new SSLCommerzError("SSLCommerz validation is temporarily unavailable");
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig({
      maxAttempts: 3,
      retryBaseDelayMs: 60_000,
      retryMaxDelayMs: 120_000,
    }),
    client,
    now: () => new Date(current),
  });

  try {
    const first = await service.reconcilePayment(fixture.payment._id);
    assert.equal(first.status, "UNRESOLVED");
    assert.equal(first.status === "UNRESOLVED" && first.attempts, 1);
    assert.equal(first.status === "UNRESOLVED" && first.nextReconciliationAt.getTime(), current.getTime() + 60_000);

    const tooEarly = await service.reconcilePayment(fixture.payment._id);
    assert.equal(tooEarly.status, "SKIPPED");

    current = new Date(current.getTime() + 60_000);
    const second = await service.reconcilePayment(fixture.payment._id);
    assert.equal(second.status, "UNRESOLVED");
    assert.equal(second.status === "UNRESOLVED" && second.attempts, 2);
    assert.equal(second.status === "UNRESOLVED" && second.nextReconciliationAt.getTime(), current.getTime() + 120_000);

    current = new Date(current.getTime() + 120_000);
    const third = await service.reconcilePayment(fixture.payment._id);
    assert.equal(third.status, "EXHAUSTED");
    assert.equal(third.status === "EXHAUSTED" && third.attempts, 3);

    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.reconciliationStatus, "EXHAUSTED");
    assert.equal(payment.reconciliationAttempts, 3);
    assert.equal(payment.nextReconciliationAt, undefined);
    assert.equal(payment.paymentStatus, "PENDING");

    current = new Date(current.getTime() + 1_000_000);
    const afterExhaustion = await service.reconcilePayment(fixture.payment._id);
    assert.equal(afterExhaustion.status, "SKIPPED");
    assert.equal(calculateRetryDelayMs(4, createConfig()), 120_000);

    const dueFilter = buildDuePaymentFilter(new Date(current), 3);
    assert.deepEqual(dueFilter.paymentStatus, { $in: ["INITIATED", "PENDING"] });
  } finally {
    models.restore();
  }
});

test("scheduler prevents overlapping runs and skips when the distributed lock is held", async () => {
  let releaseBatch: (() => void) | undefined;
  const batch = new Promise<ReconciliationRunSummary>((resolve) => {
    releaseBatch = () =>
      resolve({ scanned: 1, processed: 1, settled: 1, unresolved: 0, skipped: 0 });
  });
  let runBatchCalls = 0;
  const service = {
    runBatch: async () => {
      runBatchCalls += 1;
      return batch;
    },
  } as unknown as PaymentReconciliationService;
  const lock: ReconciliationLock & {
    acquireCalls: number;
    releaseCalls: number;
    allowAcquire: boolean;
  } = {
    acquireCalls: 0,
    releaseCalls: 0,
    allowAcquire: true,
    acquire: async () => {
      lock.acquireCalls += 1;
      return lock.allowAcquire;
    },
    release: async () => {
      lock.releaseCalls += 1;
    },
  };
  const scheduler = new PaymentReconciliationScheduler({
    service,
    config: createConfig(),
    lock,
    lockLeaseMs: 60_000,
    logger: () => {},
  });

  const first = scheduler.runOnce();
  const overlapping = await scheduler.runOnce();
  assert.equal(overlapping, "ALREADY_RUNNING");
  releaseBatch?.();
  const firstResult = await first;
  assert.ok(typeof firstResult === "object" && firstResult.settled === 1);
  assert.equal(runBatchCalls, 1);
  assert.equal(lock.acquireCalls, 1);
  assert.equal(lock.releaseCalls, 1);

  lock.allowAcquire = false;
  const locked = await scheduler.runOnce();
  assert.equal(locked, "SKIPPED_LOCKED");
  assert.equal(runBatchCalls, 1);
  assert.equal(lock.releaseCalls, 1);
});

test("Mongo reconciliation lock allows only one owner until release or expiry", async () => {
  let docs: Doc[] = [];
  const collection = {
    updateOne: async (
      filter: QueryParams,
      update: QueryParams,
      options?: { upsert?: boolean },
    ) => {
      const index = docs.findIndex((doc) => matchesFilter(doc, filter));
      if (index >= 0) {
        docs[index] = applyUpdate(docs[index] as Doc, update);
        return { modifiedCount: 1, upsertedCount: 0 };
      }
      if (options?.upsert) {
        const id = filter._id;
        if (docs.some((doc) => equalValue(doc._id, id))) {
          throw Object.assign(new Error("duplicate lock"), { code: 11000 });
        }
        const setValues = (update.$set ?? {}) as QueryParams;
        docs.push({ _id: id, ...cloneValue(setValues) });
        return { modifiedCount: 0, upsertedCount: 1 };
      }
      return { modifiedCount: 0, upsertedCount: 0 };
    },
  };
  const fakeDatabase = {
    collection: () => collection,
  };
  const firstLock = new MongoReconciliationLock(() => fakeDatabase as any);
  const secondLock = new MongoReconciliationLock(() => fakeDatabase as any);

  try {
    assert.equal(await firstLock.acquire("worker-a", 60_000), true);
    assert.equal(await secondLock.acquire("worker-b", 60_000), false);

    await firstLock.release("worker-a");
    assert.equal(await secondLock.acquire("worker-b", 60_000), true);
    docs = [];
  } finally {
    docs = [];
  }
});

test("admin reconciliation endpoint denies customers and managers and allows administrators", async () => {
  const fixture = createFixture();
  const paymentRecord: Doc = {
    ...fixture.payment,
    gatewayStatus: "VALID",
    gatewayValidationId: "SENSITIVE-VAL-ID",
    gatewayTransactionId: "SENSITIVE-BANK-ID",
    reconciliationStatus: "UNRESOLVED",
    reconciliationAttempts: 2,
    lastReconciliationAt: new Date(START_TIME),
    reconciliationFailureReason: "Gateway amount did not match",
    nextReconciliationAt: new Date(START_TIME),
  };
  const originalFindById = Payment.findById;
  (Payment as any).findById = () =>
    createQuery(() => paymentRecord);

  const authenticateMock: RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const role = req.header("x-test-role");
    if (!role) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    (req as any).authUser = {
      id: CUSTOMER_ID.toString(),
      role,
    };
    next();
  };
  const requireAdminMock: RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const role = (req as any).authUser?.role as string | undefined;
    if (role !== "ADMIN") {
      res
        .status(403)
        .json({ success: false, message: "Administrator access is required" });
      return;
    }
    next();
  };
  const adminApp = express();
  adminApp.use(
    "/api/payments/admin",
    createAdminPaymentsRouter({
      authenticate: authenticateMock,
      requireAdmin: requireAdminMock,
    }),
  );
  const server = adminApp.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  try {
    const address = server.address() as AddressInfo;
    const baseURL = `http://127.0.0.1:${address.port}`;
    const endpoint = `${baseURL}/api/payments/admin/${fixture.payment._id.toString()}/reconciliation`;

    for (const role of ["CUSTOMER", "MANAGER"]) {
      const denied = await fetch(endpoint, {
        headers: { "x-test-role": role },
      });
      assert.equal(denied.status, 403);
      const deniedText = await denied.text();
      assert.equal(deniedText.includes("SENSITIVE-VAL-ID"), false);
    }

    const allowed = await fetch(endpoint, {
      headers: { "x-test-role": "ADMIN" },
    });
    assert.equal(allowed.status, 200);
    const body = (await allowed.json()) as {
      success: boolean;
      data: Record<string, unknown>;
    };
    assert.equal(body.success, true);
    assert.deepEqual(Object.keys(body.data).sort(), [
      "gatewayStatus",
      "lastReconciliationAt",
      "paymentStatus",
      "reconciliationAttempts",
      "reconciliationFailureReason",
      "reconciliationStatus",
      "transactionId",
    ]);
    assert.equal(body.data.transactionId, TRANSACTION_ID);
    assert.equal(body.data.paymentStatus, "PENDING");
    assert.equal(body.data.gatewayStatus, "VALID");
    assert.equal(body.data.reconciliationStatus, "UNRESOLVED");
    assert.equal(body.data.reconciliationAttempts, 2);
    assert.equal(body.data.reconciliationFailureReason, "Gateway amount did not match");
    const bodyText = JSON.stringify(body);
    assert.equal(bodyText.includes(STORE_PASSWORD), false);
    assert.equal(bodyText.includes("SENSITIVE-VAL-ID"), false);
    assert.equal(bodyText.includes("SENSITIVE-BANK-ID"), false);
    assert.equal(bodyText.includes("nextReconciliationAt"), false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    (Payment as any).findById = originalFindById;
  }
});

test("external SSLCommerz calls are mocked with synthetic credentials and no network access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  let requestedURL: URL | undefined;
  const fetchMock: typeof fetch = async (input) => {
    fetchCalls += 1;
    requestedURL = input instanceof URL ? input : new URL(String(input));
    return new Response(
      JSON.stringify({
        APIConnect: "DONE",
        no_of_trans_found: 1,
        element: [
          {
            status: "VALID",
            val_id: VALIDATION_ID,
            tran_id: TRANSACTION_ID,
            amount: String(AMOUNT),
            currency_type: "BDT",
            store_id: STORE_ID,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  globalThis.fetch = async () => {
    throw new Error("Real network access is not allowed in this test");
  };

  try {
    const client = new SSLCommerzClient(createSettings(), fetchMock);
    const result = await client.queryTransactionByTransactionId(TRANSACTION_ID);

    assert.equal(fetchCalls, 1);
    assert.equal(
      `${requestedURL?.origin}${requestedURL?.pathname}`,
      "https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php",
    );
    assert.equal(requestedURL?.searchParams.get("tran_id"), TRANSACTION_ID);
    assert.equal(requestedURL?.searchParams.get("store_id"), STORE_ID);
    assert.equal(requestedURL?.searchParams.get("format"), "json");
    assert.equal(result.APIConnect, "DONE");
    assert.equal(result.element?.[0]?.val_id, VALIDATION_ID);

    const failingClient = new SSLCommerzClient(createSettings(), async () => {
      throw new Error("socket timeout");
    });
    await assert.rejects(
      failingClient.queryTransactionByTransactionId(TRANSACTION_ID),
      (error: unknown) =>
        error instanceof SSLCommerzError &&
        error.message ===
          "SSLCommerz transaction query is temporarily unavailable" &&
        !error.message.includes(STORE_PASSWORD),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verified successful payment with pending booking is repaired through atomic settlement", async () => {
  const fixture = createFixture({
    payment: {
      paymentStatus: "SUCCESS",
      gatewayStatus: "VALID",
      gatewayValidationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-OLD-123",
      reconciliationStatus: "NOT_STARTED",
      reconciliationAttempts: 0,
    },
  });
  const models = installFakeModels(fixture.store);
  let validationCalls = 0;
  const client = createMockClient({
    validateTransaction: async () => {
      validationCalls += 1;
      return validGatewayResult();
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const first = await service.repairSuccessfulPayment(fixture.payment._id);

    assert.equal(first.status, "SETTLED");
    assert.equal(first.status === "SETTLED" && first.repaired, true);
    assert.equal(first.status === "SETTLED" && first.attempts, 1);
    assert.equal(validationCalls, 1);
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.paymentStatus, "SUCCESS");
    assert.equal(payment.gatewayValidationId, VALIDATION_ID);
    assert.equal(payment.gatewayTransactionId, "BANK-TEST-123");
    assert.ok(payment.validatedAt instanceof Date);
    assert.ok(payment.processedAt instanceof Date);
    assert.ok(payment.completedAt instanceof Date);
    assert.equal(payment.reconciliationStatus, "RESOLVED");
    assert.equal(payment.reconciliationAttempts, 1);
    assert.equal(payment.reconciliationFailureReason, "");
    assert.ok(payment.lastReconciliationAt instanceof Date);
    assert.equal(payment.nextReconciliationAt, undefined);
    const booking = fixture.store.bookings[0] as Doc;
    assert.equal((booking.payment as Doc).status, "PAID");
    assert.ok((booking.payment as Doc).paidAt instanceof Date);
    assert.equal((booking.payment as Doc).providerReference, TRANSACTION_ID);
    assert.equal((booking.payment as Doc).activePaymentId.toString(), fixture.payment._id.toString());
    assert.equal(models.notifications.length, 1);
    assert.equal(models.notifications[0]?.documents.length, 2);
    assert.equal(models.notifications[0]?.options?.ordered, true);
    assert.equal(models.sessions.length, 1);
    assert.equal(models.sessions[0]?.aborted, false);

    const second = await service.repairSuccessfulPayment(fixture.payment._id);
    assert.equal(second.status, "SKIPPED");
    assert.equal(
      second.status === "SKIPPED" && second.reason,
      "Payment is already successfully reconciled",
    );
    assert.equal(validationCalls, 1);
    assert.equal(models.notifications.length, 1);
    assert.equal((fixture.store.payments[0] as Doc).reconciliationAttempts, 1);
  } finally {
    models.restore();
  }
});

test("already consistent successful payment is not modified by repair", async () => {
  const fixture = createFixture({
    payment: {
      paymentStatus: "SUCCESS",
      gatewayStatus: "VALID",
      gatewayValidationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-TEST-123",
      validatedAt: new Date(START_TIME),
      processedAt: new Date(START_TIME),
      completedAt: new Date(START_TIME),
      reconciliationStatus: "RESOLVED",
      reconciliationFailureReason: "",
      reconciliationAttempts: 0,
    },
    booking: {
      payment: {
        status: "PAID",
        provider: "SSLCOMMERZ",
        providerReference: TRANSACTION_ID,
        paidAt: new Date(START_TIME),
      },
    },
  });
  const models = installFakeModels(fixture.store);
  let gatewayCalls = 0;
  const client = createMockClient({
    validateTransaction: async () => {
      gatewayCalls += 1;
      return validGatewayResult();
    },
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.repairSuccessfulPayment(fixture.payment._id);

    assert.equal(result.status, "SKIPPED");
    assert.equal(
      result.status === "SKIPPED" && result.reason,
      "Payment is already successfully reconciled",
    );
    assert.equal(gatewayCalls, 0);
    assert.equal(models.sessions.length, 0);
    assert.equal(models.notifications.length, 0);
    assert.deepEqual(fixture.store.payments[0], fixture.payment);
    assert.deepEqual(fixture.store.bookings[0], fixture.booking);
  } finally {
    models.restore();
  }
});

test("paid booking missing validation metadata is repaired without duplicate notifications", async () => {
  const fixture = createFixture({
    payment: {
      paymentStatus: "SUCCESS",
      gatewayStatus: "VALID",
      gatewayValidationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-OLD-123",
      reconciliationStatus: "NOT_STARTED",
      reconciliationAttempts: 0,
    },
    booking: {
      payment: {
        status: "PAID",
        provider: "SSLCOMMERZ",
        providerReference: TRANSACTION_ID,
        paidAt: new Date(START_TIME),
      },
    },
  });
  const bookingId = fixture.booking._id.toString();
  const models = installFakeModels(fixture.store, {
    existingNotifications: [
      {
        _id: new mongoose.Types.ObjectId(),
        recipientId: CUSTOMER_ID,
        type: "PAYMENT",
        href: `/dashboard/customer/bookings/${bookingId}`,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        recipientId: MANAGER_ID,
        type: "PAYMENT",
        href: `/dashboard/manager/bookings/${bookingId}`,
      },
    ],
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client: createMockClient(),
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.repairSuccessfulPayment(fixture.payment._id);

    assert.equal(result.status, "SETTLED");
    assert.equal(result.status === "SETTLED" && result.repaired, true);
    const payment = fixture.store.payments[0] as Doc;
    assert.ok(payment.validatedAt instanceof Date);
    assert.ok(payment.processedAt instanceof Date);
    assert.ok(payment.completedAt instanceof Date);
    assert.equal(payment.reconciliationStatus, "RESOLVED");
    const booking = fixture.store.bookings[0] as Doc;
    assert.equal((booking.payment as Doc).status, "PAID");
    assert.equal(
      ((booking.payment as Doc).paidAt as Date).getTime(),
      START_TIME.getTime(),
    );
    assert.equal(models.notifications.length, 0);
    assert.equal(models.sessions.length, 1);
    assert.equal(models.sessions[0]?.aborted, false);
  } finally {
    models.restore();
  }
});

test("gateway mismatch during repair leaves the record unresolved without changing booking payment", async () => {
  const fixture = createFixture({
    payment: {
      paymentStatus: "SUCCESS",
      gatewayStatus: "VALID",
      gatewayValidationId: VALIDATION_ID,
      gatewayTransactionId: "BANK-OLD-123",
      reconciliationStatus: "NOT_STARTED",
      reconciliationAttempts: 0,
    },
  });
  const models = installFakeModels(fixture.store);
  const client = createMockClient({
    validateTransaction: async () =>
      validGatewayResult({ amount: String(AMOUNT + 1) }),
  });
  const service = new PaymentReconciliationService({
    settings: createSettings(),
    config: createConfig(),
    client,
    now: () => new Date(START_TIME),
  });

  try {
    const result = await service.repairSuccessfulPayment(fixture.payment._id);

    assert.equal(result.status, "UNRESOLVED");
    assert.equal(
      result.status === "UNRESOLVED" && result.reason,
      "Gateway amount did not match",
    );
    const payment = fixture.store.payments[0] as Doc;
    assert.equal(payment.paymentStatus, "SUCCESS");
    assert.equal(payment.reconciliationStatus, "UNRESOLVED");
    assert.equal(payment.reconciliationAttempts, 1);
    assert.equal(payment.reconciliationFailureReason, "Gateway amount did not match");
    assert.ok(payment.nextReconciliationAt instanceof Date);
    const booking = fixture.store.bookings[0] as Doc;
    assert.equal((booking.payment as Doc).status, "PENDING");
    assert.equal(models.sessions.length, 0);
    assert.equal(models.notifications.length, 0);
  } finally {
    models.restore();
  }
});

test("reconciliation configuration validates bounds and retry delays", () => {
  const defaults = loadReconciliationConfig({});
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.batchSize, 10);
  assert.equal(defaults.maxAttempts, 5);

  const configured = loadReconciliationConfig({
    PAYMENT_RECONCILIATION_ENABLED: "false",
    PAYMENT_RECONCILIATION_INTERVAL_MS: "60000",
    PAYMENT_RECONCILIATION_BATCH_SIZE: "5",
    PAYMENT_RECONCILIATION_MAX_ATTEMPTS: "4",
    PAYMENT_RECONCILIATION_RETRY_BASE_MS: "10000",
    PAYMENT_RECONCILIATION_RETRY_MAX_MS: "30000",
  });
  assert.equal(configured.enabled, false);
  assert.equal(configured.intervalMs, 60000);
  assert.equal(configured.batchSize, 5);
  assert.equal(configured.maxAttempts, 4);
  assert.equal(configured.retryBaseDelayMs, 10000);
  assert.equal(configured.retryMaxDelayMs, 30000);

  assert.throws(() =>
    loadReconciliationConfig({
      PAYMENT_RECONCILIATION_RETRY_BASE_MS: "30000",
      PAYMENT_RECONCILIATION_RETRY_MAX_MS: "10000",
    }),
  );
  assert.throws(() =>
    loadReconciliationConfig({ PAYMENT_RECONCILIATION_BATCH_SIZE: "0" }),
  );
  assert.throws(() =>
    loadReconciliationConfig({ PAYMENT_RECONCILIATION_ENABLED: "yes" }),
  );
});
