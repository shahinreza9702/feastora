import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import mongoose from "mongoose";
import app from "../../app.ts";
import { Payment } from "../../models/payment.model.ts";
import { createPaymentReconciliationScheduler } from "./payment-reconciliation.scheduler.ts";

function mockPaymentFind(result: unknown[]): () => void {
  const originalFind = Payment.find;
  const chainable = {
    sort: () => chainable,
    limit: () => chainable,
    select: () => chainable,
    lean: () => Promise.resolve(result),
  };
  (Payment as any).find = () => chainable;
  return () => {
    Payment.find = originalFind;
  };
}

function setupTestEnv(): () => void {
  const originalEnv = { ...process.env };
  process.env.CRON_SECRET = "test-cron-secret";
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

async function postReconciliation(
  server: any,
  authHeader?: string,
): Promise<Response> {
  const address = server.address() as AddressInfo;
  const baseURL = `http://127.0.0.1:${address.port}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (authHeader) {
    headers.Authorization = authHeader;
  }
  return fetch(`${baseURL}/api/internal/reconciliation/run`, {
    method: "POST",
    headers,
    redirect: "manual",
  });
}

test("CRON_SECRET missing returns 401", async () => {
  const originalSecret = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  const restore = () => {
    if (originalSecret !== undefined) process.env.CRON_SECRET = originalSecret;
    else delete process.env.CRON_SECRET;
  };
  try {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    try {
      const response = await postReconciliation(server);
      assert.equal(response.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    restore();
  }
});

test("Invalid CRON_SECRET returns 401", async () => {
  const restore = setupTestEnv();
  try {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    try {
      const response = await postReconciliation(server, "Bearer wrong-secret");
      assert.equal(response.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    restore();
  }
});

test("Valid CRON_SECRET with SSLCommerz not configured returns 503", async () => {
  const restore = setupTestEnv();
  delete process.env.SSLCOMMERZ_STORE_ID;
  delete process.env.SSLCOMMERZ_STORE_PASSWORD;
  try {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    try {
      const response = await postReconciliation(server, "Bearer test-cron-secret");
      assert.equal(response.status, 503);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    restore();
  }
});

test("Valid CRON_SECRET invokes runBatch and returns aggregate counts", async () => {
  const restore = setupTestEnv();
  const restoreFind = mockPaymentFind([]);
  try {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    try {
      const response = await postReconciliation(server, "Bearer test-cron-secret");
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.success, true);
      assert.equal(body.data.scanned, 0);
      assert.equal(body.data.processed, 0);
      assert.equal(body.data.settled, 0);
      assert.equal(body.data.unresolved, 0);
      assert.equal(body.data.skipped, 0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    restore();
    restoreFind();
  }
});

test("Scheduler disabled when PAYMENT_RECONCILIATION_ENABLED=false", () => {
  const original = process.env.PAYMENT_RECONCILIATION_ENABLED;
  process.env.PAYMENT_RECONCILIATION_ENABLED = "false";
  try {
    const scheduler = createPaymentReconciliationScheduler();
    assert.equal(scheduler, undefined);
  } finally {
    if (original !== undefined) {
      process.env.PAYMENT_RECONCILIATION_ENABLED = original;
    } else {
      delete process.env.PAYMENT_RECONCILIATION_ENABLED;
    }
  }
});

test("Scheduler enabled when PAYMENT_RECONCILIATION_ENABLED=true with SSLCommerz", () => {
  const original = process.env.PAYMENT_RECONCILIATION_ENABLED;
  process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
  process.env.SSLCOMMERZ_STORE_ID = "test_store";
  process.env.SSLCOMMERZ_STORE_PASSWORD = "test_password";
  process.env.SSLCOMMERZ_IS_SANDBOX = "true";
  try {
    const scheduler = createPaymentReconciliationScheduler();
    assert.ok(scheduler !== undefined);
    assert.equal(typeof scheduler.start, "function");
    assert.equal(typeof scheduler.stop, "function");
    assert.equal(typeof scheduler.runOnce, "function");
  } finally {
    if (original !== undefined) {
      process.env.PAYMENT_RECONCILIATION_ENABLED = original;
    } else {
      delete process.env.PAYMENT_RECONCILIATION_ENABLED;
    }
    delete process.env.SSLCOMMERZ_STORE_ID;
    delete process.env.SSLCOMMERZ_STORE_PASSWORD;
    delete process.env.SSLCOMMERZ_IS_SANDBOX;
  }
});
