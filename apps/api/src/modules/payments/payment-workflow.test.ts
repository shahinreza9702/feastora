import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import test from "node:test";
import { Payment } from "../../models/payment.model.ts";
import {
  amountsMatch,
  bookingPaymentStatusForOutcome,
  canAccessPayment,
  gatewayCallbackSchema,
  initiatePaymentSchema,
  isPaymentEligible,
  matchesGatewayValidation,
  paymentListQuerySchema,
  paymentSettlementDecision,
} from "./payment-workflow.ts";
import {
  hasValidCallbackSignature,
  loadSSLCommerzSettings,
  SSLCommerzClient,
  SSLCommerzError,
  type SSLCommerzSettings,
} from "./sslcommerz.service.ts";

const fakeStorePassword = randomBytes(32).toString("hex");
const fakeStoreId = `test-${randomBytes(8).toString("hex")}`;

function testSettings(
  overrides: NodeJS.ProcessEnv = {},
): SSLCommerzSettings {
  const settings = loadSSLCommerzSettings({
    SSLCOMMERZ_STORE_ID: fakeStoreId,
    SSLCOMMERZ_STORE_PASSWORD: fakeStorePassword,
    SSLCOMMERZ_IS_SANDBOX: "true",
    BETTER_AUTH_URL: "https://api.example.test",
    WEB_ORIGIN: "https://web.example.test",
    ...overrides,
  });
  assert.ok(settings);
  return settings;
}

function gatewayResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function urlFromInput(input: RequestInfo | URL): URL {
  if (input instanceof URL) return input;
  return new URL(typeof input === "string" ? input : input.url);
}

test("payment requests accept only a booking ID and billing address", () => {
  const request = {
    bookingId: "507f1f77bcf86cd799439011",
    billingDetails: {
      address: "100 Example Road",
      city: "Dhaka",
      postcode: "1207",
      country: "Bangladesh",
    },
  };
  assert.equal(initiatePaymentSchema.safeParse(request).success, true);
  assert.equal(
    initiatePaymentSchema.safeParse({ ...request, amount: 1 }).success,
    false,
  );
  assert.equal(
    initiatePaymentSchema.safeParse({
      ...request,
      transactionId: "client-controlled",
    }).success,
    false,
  );
  assert.equal(
    initiatePaymentSchema.safeParse({
      ...request,
      billingDetails: { ...request.billingDetails, cardNumber: "1234" },
    }).success,
    false,
  );
});

test("payment eligibility requires a completed unpaid BDT booking in gateway range", () => {
  const booking = {
    status: "COMPLETED",
    currency: "BDT",
    totalAmount: 125.5,
    payment: { status: "UNPAID" },
  };
  assert.equal(isPaymentEligible(booking), true);
  assert.equal(
    isPaymentEligible({ ...booking, status: "CONFIRMED" }),
    false,
  );
  assert.equal(
    isPaymentEligible({ ...booking, payment: { status: "PENDING" } }),
    false,
  );
  assert.equal(
    isPaymentEligible({ ...booking, payment: { status: "PAID" } }),
    false,
  );
  assert.equal(
    isPaymentEligible({ ...booking, totalAmount: 9.99 }),
    false,
  );
  assert.equal(
    isPaymentEligible({ ...booking, totalAmount: 500000.01 }),
    false,
  );
  assert.equal(
    isPaymentEligible({ ...booking, totalAmount: 10.001 }),
    false,
  );
});

test("payment records are visible only to their customer or administrators", () => {
  const customerId = "507f1f77bcf86cd799439011";
  const otherId = "507f1f77bcf86cd799439012";
  const payment = { customerId: { toString: () => customerId } };
  assert.equal(canAccessPayment("CUSTOMER", customerId, payment), true);
  assert.equal(canAccessPayment("CUSTOMER", otherId, payment), false);
  assert.equal(canAccessPayment("MANAGER", customerId, payment), false);
  assert.equal(canAccessPayment("ADMIN", otherId, payment), true);
});

test("failed and cancelled outcomes never map a booking to paid", () => {
  assert.equal(bookingPaymentStatusForOutcome("SUCCESS"), "PAID");
  assert.equal(bookingPaymentStatusForOutcome("FAILED"), "FAILED");
  assert.equal(bookingPaymentStatusForOutcome("CANCELLED"), "UNPAID");
});

test("duplicate settlement callbacks are idempotent and terminal attempts cannot change outcome", () => {
  assert.equal(paymentSettlementDecision("PENDING", "SUCCESS"), "SETTLE");
  assert.equal(paymentSettlementDecision("SUCCESS", "SUCCESS"), "IDEMPOTENT");
  assert.equal(paymentSettlementDecision("FAILED", "FAILED"), "IDEMPOTENT");
  assert.equal(paymentSettlementDecision("SUCCESS", "FAILED"), "CONFLICT");
  assert.equal(paymentSettlementDecision("CANCELLED", "SUCCESS"), "CONFLICT");
});

test("amount and validation checks compare exact BDT cents", () => {
  assert.equal(amountsMatch("125.50", 125.5), true);
  assert.equal(amountsMatch("125.49", 125.5), false);
  assert.equal(amountsMatch("125.501", 125.5), false);
  assert.equal(amountsMatch("10.00", 10.001), false);
  assert.equal(amountsMatch("not-an-amount", 125.5), false);

  const expected = {
    transactionId: "CPTEST123",
    amount: 125.5,
    currency: "BDT",
    storeId: fakeStoreId,
  };
  const callback = {
    tran_id: expected.transactionId,
    val_id: "validation-123",
    amount: "125.50",
    currency: "BDT",
  };
  const validation = {
    status: "VALID",
    val_id: "validation-123",
    tran_id: expected.transactionId,
    amount: "125.50",
    currency_type: "BDT",
    store_id: fakeStoreId,
  };
  assert.equal(matchesGatewayValidation(expected, callback, validation), true);
  assert.equal(
    matchesGatewayValidation(expected, callback, { ...validation, amount: "125.49" }),
    false,
  );
  assert.equal(
    matchesGatewayValidation(expected, callback, {
      ...validation,
      currency_type: "USD",
    }),
    false,
  );
  assert.equal(
    matchesGatewayValidation(
      expected,
      { tran_id: expected.transactionId, val_id: "validation-123" },
      validation,
    ),
    true,
  );
});

test("payment query filters validate status, dates, and pagination", () => {
  assert.equal(paymentListQuerySchema.safeParse({ status: "SUCCESS" }).success, true);
  assert.equal(paymentListQuerySchema.safeParse({ status: "REFUNDED" }).success, false);
  assert.equal(paymentListQuerySchema.safeParse({ pageSize: "51" }).success, false);
  assert.equal(
    paymentListQuerySchema.safeParse({ from: "2027-02-02", to: "2027-02-01" })
      .success,
    false,
  );
});

test("payment records validate without writing to MongoDB", async () => {
  const payment = new Payment({
    bookingId: new mongoose.Types.ObjectId(),
    customerId: new mongoose.Types.ObjectId(),
    transactionId: "CP-TEST-SCHEMA",
    amount: 125.5,
    currency: "BDT",
    paymentStatus: "INITIATED",
    initiatedAt: new Date(),
  });
  await assert.doesNotReject(payment.validate());

  const invalidPayment = new Payment({
    bookingId: new mongoose.Types.ObjectId(),
    customerId: new mongoose.Types.ObjectId(),
    transactionId: "CP-TEST-OUT-OF-RANGE",
    amount: 500000.01,
    currency: "BDT",
    paymentStatus: "INITIATED",
    initiatedAt: new Date(),
  });
  await assert.rejects(invalidPayment.validate());
});

test("SSLCommerz credentials are optional but partial credentials stay disabled", () => {
  assert.equal(loadSSLCommerzSettings({}), undefined);
  assert.equal(
    loadSSLCommerzSettings({ SSLCOMMERZ_STORE_ID: fakeStoreId }),
    undefined,
  );
});

test("live SSLCommerz mode requires HTTPS origins", () => {
  assert.throws(
    () =>
      loadSSLCommerzSettings({
        SSLCOMMERZ_STORE_ID: fakeStoreId,
        SSLCOMMERZ_STORE_PASSWORD: fakeStorePassword,
        SSLCOMMERZ_IS_SANDBOX: "false",
        BETTER_AUTH_URL: "http://api.example.test",
        WEB_ORIGIN: "https://web.example.test",
      }),
    SSLCommerzError,
  );
  assert.throws(
    () =>
      loadSSLCommerzSettings({
        SSLCOMMERZ_STORE_ID: fakeStoreId,
        SSLCOMMERZ_STORE_PASSWORD: fakeStorePassword,
        SSLCOMMERZ_IS_SANDBOX: "sometimes",
        BETTER_AUTH_URL: "https://api.example.test",
        WEB_ORIGIN: "https://web.example.test",
      }),
    SSLCommerzError,
  );
});

test("checkout session uses the official sandbox endpoint and server-provided amount", async () => {
  let calledURL: URL | undefined;
  let parameters: URLSearchParams | undefined;
  let redirectMode: RequestRedirect | undefined;
  const fetchMock: typeof fetch = async (input, init) => {
    calledURL = urlFromInput(input);
    parameters = new URLSearchParams(String(init?.body));
    redirectMode = init?.redirect;
    return gatewayResponse({
      status: "SUCCESS",
      GatewayPageURL:
        "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?session=test-session",
    });
  };
  const client = new SSLCommerzClient(testSettings(), fetchMock);
  const result = await client.initiateSession({
    amount: "125.50",
    transactionId: "CP-TEST-1",
    customerName: "Test Customer",
    customerEmail: "customer@example.test",
    customerPhone: "+8801700000000",
    billingAddress: "100 Example Road",
    billingCity: "Dhaka",
    billingPostcode: "1207",
    billingCountry: "Bangladesh",
    productName: "Test Catering Package",
  });

  assert.equal(calledURL?.toString(), "https://sandbox.sslcommerz.com/gwprocess/v4/api.php");
  assert.equal(parameters?.get("total_amount"), "125.50");
  assert.equal(parameters?.get("currency"), "BDT");
  assert.equal(redirectMode, "error");
  assert.equal(parameters?.get("tran_id"), "CP-TEST-1");
  assert.equal(parameters?.get("cus_country"), "Bangladesh");
  assert.equal(parameters?.get("shipping_method"), "NO");
  assert.equal(
    parameters?.get("success_url"),
    "https://api.example.test/api/payments/callbacks/success",
  );
  assert.equal(
    result.redirectUrl,
    "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?session=test-session",
  );
});

test("checkout rejects a redirect URL outside the configured SSLCommerz host", async () => {
  const fetchMock: typeof fetch = async () =>
    gatewayResponse({
      status: "SUCCESS",
      GatewayPageURL: "https://attacker.example/checkout",
    });
  const client = new SSLCommerzClient(testSettings(), fetchMock);
  await assert.rejects(
    client.initiateSession({
      amount: "100.00",
      transactionId: "CP-TEST-2",
      customerName: "Test Customer",
      customerEmail: "customer@example.test",
      customerPhone: "+8801700000000",
      billingAddress: "100 Example Road",
      billingCity: "Dhaka",
      billingPostcode: "1207",
      billingCountry: "Bangladesh",
      productName: "Test Catering Package",
    }),
    /untrusted checkout URL/,
  );
});

test("transaction validation uses the provider validation endpoint", async () => {
  let requestedURL: URL | undefined;
  const fetchMock: typeof fetch = async (input) => {
    requestedURL = urlFromInput(input);
    return gatewayResponse({
      status: "VALID",
      val_id: "validation-123",
      tran_id: "CP-TEST-3",
      amount: "100.00",
      currency_type: "BDT",
    });
  };
  const client = new SSLCommerzClient(testSettings(), fetchMock);
  const result = await client.validateTransaction("validation-123");

  assert.ok(requestedURL);
  assert.equal(
    requestedURL.origin + requestedURL.pathname,
    "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php",
  );
  assert.equal(requestedURL?.searchParams.get("val_id"), "validation-123");
  assert.equal(requestedURL?.searchParams.get("v"), "1");
  assert.equal(requestedURL?.searchParams.get("format"), "json");
  assert.equal(result.status, "VALID");
});

test("checkout rejects malformed gateway responses without echoing provider content", async () => {
  const fetchMock: typeof fetch = async () =>
    new Response("not-json", { status: 502 });
  const client = new SSLCommerzClient(testSettings(), fetchMock);
  await assert.rejects(
    client.initiateSession({
      amount: "100.00",
      transactionId: "CP-TEST-4",
      customerName: "Test Customer",
      customerEmail: "customer@example.test",
      customerPhone: "+8801700000000",
      billingAddress: "100 Example Road",
      billingCity: "Dhaka",
      billingPostcode: "1207",
      billingCountry: "Bangladesh",
      productName: "Test Catering Package",
    }),
    (error: unknown) =>
      error instanceof SSLCommerzError &&
      error.message === "SSLCommerz returned an invalid response",
  );
});

test("optional provider callback signature follows the provider hash and is tamper resistant", () => {
  const values: Record<string, string> = {
    amount: "100.00",
    status: "FAILED",
    tran_id: "CP-TEST-5",
    store_passwd: createHash("md5").update(fakeStorePassword).digest("hex"),
  };
  const signedFields = ["amount", "status", "tran_id"];
  const signedValue = Object.keys(values)
    .sort()
    .map((key) => `${key}=${values[key]}`)
    .join("&");
  const payload = gatewayCallbackSchema.parse({
    amount: "100.00",
    status: "FAILED",
    tran_id: "CP-TEST-5",
    verify_key: signedFields.join(","),
    verify_sign: createHash("md5").update(signedValue).digest("hex"),
  });
  assert.equal(hasValidCallbackSignature(payload, fakeStorePassword), true);
  assert.equal(
    hasValidCallbackSignature(
      { ...payload, amount: "99.00" },
      fakeStorePassword,
    ),
    false,
  );
  assert.equal(
    hasValidCallbackSignature(
      { ...payload, verify_sign: "invalid-signature" },
      fakeStorePassword,
    ),
    false,
  );
});
