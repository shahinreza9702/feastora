import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  gatewayCallbackSchema,
  type GatewayValidationResult,
} from "./payment-workflow.ts";

export class SSLCommerzError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SSLCommerzError";
  }
}

export interface SSLCommerzSettings {
  storeId: string;
  storePassword: string;
  sandbox: boolean;
  apiRoot: string;
  apiOrigin: string;
  webOrigin: string;
  callbackBaseUrl: string;
}

export type GatewayCallback = z.infer<typeof gatewayCallbackSchema>;

export interface GatewaySessionInput {
  amount: string;
  transactionId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  billingAddress: string;
  billingCity: string;
  billingPostcode: string;
  billingCountry: string;
  productName: string;
}

export interface GatewaySession {
  redirectUrl: string;
}

const gatewayValidationResponseSchema = z
  .object({
    status: z.string().max(20).optional(),
    val_id: z.string().max(100).optional(),
    tran_id: z.string().max(100).optional(),
    amount: z.union([z.string().max(30), z.number().finite()]).optional(),
    currency_type: z.string().max(10).optional(),
    currency: z.string().max(10).optional(),
    store_id: z.string().max(100).optional(),
    bank_tran_id: z.string().max(100).optional(),
  })
  .passthrough();

const gatewayTransactionQueryResponseSchema = z
  .object({
    APIConnect: z.string().max(30).optional(),
    no_of_trans_found: z
      .union([z.number().finite(), z.string().max(10)])
      .optional(),
    element: z.array(gatewayValidationResponseSchema).max(100).optional(),
  })
  .passthrough();

export type GatewayTransactionQueryResult = z.infer<
  typeof gatewayTransactionQueryResponseSchema
>;

function parseOrigin(value: string, label: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SSLCommerzError(`${label} must be a valid HTTP(S) origin`);
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new SSLCommerzError(`${label} must be a valid HTTP(S) origin`);
  }
  return url.origin;
}

export function loadSSLCommerzSettings(
  environment: NodeJS.ProcessEnv = process.env,
): SSLCommerzSettings | undefined {
  const storeId = environment.SSLCOMMERZ_STORE_ID?.trim();
  const storePassword = environment.SSLCOMMERZ_STORE_PASSWORD?.trim();
  if (!storeId || !storePassword) return undefined;

  const sandboxValue = (environment.SSLCOMMERZ_IS_SANDBOX ?? "true")
    .trim()
    .toLowerCase();
  if (sandboxValue !== "true" && sandboxValue !== "false") {
    throw new SSLCommerzError(
      "SSLCOMMERZ_IS_SANDBOX must be either true or false",
    );
  }

  const sandbox = sandboxValue === "true";
  const apiOrigin = parseOrigin(
    environment.BETTER_AUTH_URL?.trim() ||
      `http://localhost:${environment.PORT?.trim() || "5000"}`,
    "BETTER_AUTH_URL",
  );
  const configuredWebOrigin =
    environment.WEB_ORIGIN?.split(",")[0]?.trim() || "http://localhost:3000";
  const webOrigin = parseOrigin(configuredWebOrigin, "WEB_ORIGIN");
  if (
    !sandbox &&
    (new URL(apiOrigin).protocol !== "https:" ||
      new URL(webOrigin).protocol !== "https:")
  ) {
    throw new SSLCommerzError(
      "Live SSLCommerz payments require HTTPS API and web origins",
    );
  }

  let callbackBaseUrl = apiOrigin;
  const callbackBaseUrlEnv = environment.SSLCOMMERZ_CALLBACK_BASE_URL?.trim();
  if (callbackBaseUrlEnv) {
    let url: URL;
    try {
      url = new URL(callbackBaseUrlEnv);
    } catch {
      throw new SSLCommerzError("SSLCOMMERZ_CALLBACK_BASE_URL must be a valid URL");
    }
    if (url.protocol !== "https:") {
      throw new SSLCommerzError("SSLCOMMERZ_CALLBACK_BASE_URL must use HTTPS");
    }
    if (url.pathname !== "/" || url.search || url.hash) {
      throw new SSLCommerzError(
        "SSLCOMMERZ_CALLBACK_BASE_URL must be an origin only (no path, query, or hash)",
      );
    }
    callbackBaseUrl = url.origin;
  }

  return {
    storeId,
    storePassword,
    sandbox,
    apiRoot: sandbox
      ? "https://sandbox.sslcommerz.com"
      : "https://securepay.sslcommerz.com",
    apiOrigin,
    webOrigin,
    callbackBaseUrl,
  };
}

function assertGatewayURL(value: unknown, settings: SSLCommerzSettings): string {
  if (typeof value !== "string") {
    throw new SSLCommerzError("SSLCommerz did not return a hosted checkout URL");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SSLCommerzError("SSLCommerz returned an invalid hosted checkout URL");
  }
  const expectedHost = settings.sandbox
    ? "sandbox.sslcommerz.com"
    : "securepay.sslcommerz.com";
  if (
    url.protocol !== "https:" ||
    url.hostname !== expectedHost ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  ) {
    throw new SSLCommerzError("SSLCommerz returned an untrusted checkout URL");
  }
  return url.toString();
}

export class SSLCommerzClient {
  private readonly settings: SSLCommerzSettings;
  private readonly fetchImplementation: typeof fetch;

  constructor(
    settings: SSLCommerzSettings,
    fetchImplementation: typeof fetch = fetch,
  ) {
    this.settings = settings;
    this.fetchImplementation = fetchImplementation;
  }

  async initiateSession(input: GatewaySessionInput): Promise<GatewaySession> {
    const parameters = new URLSearchParams({
      store_id: this.settings.storeId,
      store_passwd: this.settings.storePassword,
      total_amount: input.amount,
      currency: "BDT",
      tran_id: input.transactionId,
      success_url: new URL("/api/payments/callbacks/success", this.settings.callbackBaseUrl).toString(),
      fail_url: new URL("/api/payments/callbacks/fail", this.settings.callbackBaseUrl).toString(),
      cancel_url: new URL("/api/payments/callbacks/cancel", this.settings.callbackBaseUrl).toString(),
      ipn_url: new URL("/api/payments/callbacks/ipn", this.settings.callbackBaseUrl).toString(),
      cus_name: input.customerName,
      cus_email: input.customerEmail,
      cus_add1: input.billingAddress,
      cus_city: input.billingCity,
      cus_postcode: input.billingPostcode,
      cus_country: input.billingCountry,
      cus_phone: input.customerPhone,
      shipping_method: "NO",
      num_of_item: "1",
      product_name: input.productName,
      product_category: "Catering",
      product_profile: "general",
    });

    let response: Response;
    try {
      response = await this.fetchImplementation(
        new URL("/gwprocess/v4/api.php", this.settings.apiRoot),
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: parameters,
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch {
      throw new SSLCommerzError("SSLCommerz checkout is temporarily unavailable");
    }

    const body = await readGatewayBody(response);
    if (!response.ok || body.status !== "SUCCESS") {
      throw new SSLCommerzError("SSLCommerz could not start the checkout session");
    }
    return {
      redirectUrl: assertGatewayURL(body.GatewayPageURL, this.settings),
    };
  }

  async validateTransaction(valId: string): Promise<GatewayValidationResult> {
    const url = new URL(
      "/validator/api/validationserverAPI.php",
      this.settings.apiRoot,
    );
    url.search = new URLSearchParams({
      val_id: valId,
      store_id: this.settings.storeId,
      store_passwd: this.settings.storePassword,
      v: "1",
      format: "json",
    }).toString();

    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new SSLCommerzError("SSLCommerz validation is temporarily unavailable");
    }

    const body = await readGatewayBody(response);
    if (!response.ok) {
      throw new SSLCommerzError("SSLCommerz validation could not be completed");
    }
    const parsed = gatewayValidationResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new SSLCommerzError("SSLCommerz returned an invalid validation response");
    }
    return parsed.data;
  }

  async queryTransactionByTransactionId(
    transactionId: string,
  ): Promise<GatewayTransactionQueryResult> {
    const normalizedTransactionId = transactionId.trim();
    if (!normalizedTransactionId || normalizedTransactionId.length > 100) {
      throw new SSLCommerzError("A valid transaction ID is required for transaction query");
    }
    const url = new URL(
      "/validator/api/merchantTransIDvalidationAPI.php",
      this.settings.apiRoot,
    );
    url.search = new URLSearchParams({
      tran_id: normalizedTransactionId,
      store_id: this.settings.storeId,
      store_passwd: this.settings.storePassword,
      v: "1",
      format: "json",
    }).toString();

    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new SSLCommerzError("SSLCommerz transaction query is temporarily unavailable");
    }

    const body = await readGatewayBody(response);
    if (!response.ok) {
      throw new SSLCommerzError("SSLCommerz transaction query could not be completed");
    }
    const parsed = gatewayTransactionQueryResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new SSLCommerzError(
        "SSLCommerz returned an invalid transaction query response",
      );
    }
    if (parsed.data.APIConnect !== "DONE") {
      throw new SSLCommerzError("SSLCommerz transaction query could not be completed");
    }
    return parsed.data;
  }
}

async function readGatewayBody(
  response: Response,
): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SSLCommerzError("SSLCommerz returned an invalid response");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new SSLCommerzError("SSLCommerz returned an invalid response");
  }
  return body as Record<string, unknown>;
}

export function hasValidCallbackSignature(
  payload: GatewayCallback,
  storePassword: string,
): boolean {
  const { verify_key: verifyKey, verify_sign: verifySign } = payload;
  if (!verifyKey || !verifySign || !/^[a-f\d]{32}$/i.test(verifySign)) {
    return false;
  }
  const keys = verifyKey.split(",");
  if (
    keys.length === 0 ||
    new Set(keys).size !== keys.length ||
    keys.some((key) => !/^[a-zA-Z0-9_]+$/.test(key))
  ) {
    return false;
  }

  const values: Record<string, string> = {};
  for (const key of keys) {
    const value = payload[key];
    if (typeof value !== "string" && typeof value !== "number") return false;
    values[key] = String(value);
  }
  values.store_passwd = createHash("md5").update(storePassword).digest("hex");
  const hashString = Object.keys(values)
    .sort()
    .map((key) => `${key}=${values[key]}`)
    .join("&");
  const expected = createHash("md5").update(hashString).digest();
  let supplied: Buffer;
  try {
    supplied = Buffer.from(verifySign, "hex");
  } catch {
    return false;
  }
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
