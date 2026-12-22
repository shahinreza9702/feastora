import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import test from "node:test";
import proxyApp from "./callback-proxy.ts";

const ALLOWED_PATHS = [
  "/api/payments/callbacks/success",
  "/api/payments/callbacks/fail",
  "/api/payments/callbacks/cancel",
  "/api/payments/callbacks/ipn",
];

const DENIED_PATHS = [
  "/api/payments/my",
  "/api/payments/manager",
  "/api/payments/admin",
  "/api/bookings",
  "/api/auth",
  "/",
];

// Only intercept fetch calls to the target (localhost:5000).
// All other URLs (including the proxy's own port) go through originalFetch.
function mockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): () => void {
  const originalFetch = globalThis.fetch;
  (globalThis.fetch as any) = async (url: any, init?: RequestInit) => {
    const urlStr = String(url);
    if (urlStr.includes("localhost:5000") || urlStr.includes("127.0.0.1:5000")) {
      return handler(urlStr, init);
    }
    return originalFetch(url, init);
  };
  return () => {
    globalThis.fetch = originalFetch;
  };
}

async function request(
  server: any,
  method: string,
  path: string,
  body?: Record<string, string>,
): Promise<Response> {
  const address = server.address() as AddressInfo;
  const baseURL = `http://127.0.0.1:${address.port}`;
  const init: RequestInit = { method, redirect: "manual" };
  if (body) {
    init.headers = { "Content-Type": "application/x-www-form-urlencoded" };
    init.body = new URLSearchParams(body).toString();
  }
  return fetch(`${baseURL}${path}`, init);
}

function startServer(): Promise<any> {
  return new Promise((resolve) => {
    const server = createServer(proxyApp);
    server.listen(0, () => resolve(server));
  });
}

for (const path of ALLOWED_PATHS) {
  test(`POST ${path} is forwarded to target`, async () => {
    let receivedBody = "";
    let receivedUrl = "";
    const restoreFetch = mockFetch((url, init) => {
      receivedUrl = url;
      receivedBody = (init?.body as string) ?? "";
      return new Response("OK", { status: 200, headers: { "Content-Type": "text/plain" } });
    });

    const server = await startServer();
    try {
      const response = await request(server, "POST", path, {
        tran_id: "TEST123",
        status: "SUCCESS",
        val_id: "VAL456",
      });

      assert.equal(response.status, 200);
      const text = await response.text();
      assert.equal(text, "OK");
      assert.ok(receivedUrl.includes(path));
      assert.ok(receivedBody.includes("tran_id=TEST123"));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      restoreFetch();
    }
  });
}

test("unknown route returns 404", async () => {
  const restoreFetch = mockFetch(() => {
    assert.fail("fetch should not be called for unknown routes");
    return new Response();
  });

  const server = await startServer();
  try {
    for (const path of DENIED_PATHS) {
      const response = await request(server, "POST", path, { tran_id: "X" });
      assert.equal(response.status, 404);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("GET request to allowed path returns 405", async () => {
  const restoreFetch = mockFetch(() => {
    assert.fail("fetch should not be called for GET requests");
    return new Response();
  });

  const server = await startServer();
  try {
    for (const path of ALLOWED_PATHS) {
      const response = await request(server, "GET", path);
      assert.equal(response.status, 405);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("PUT request to allowed path returns 405", async () => {
  const restoreFetch = mockFetch(() => {
    assert.fail("fetch should not be called for PUT requests");
    return new Response();
  });

  const server = await startServer();
  try {
    const response = await request(server, "PUT", ALLOWED_PATHS[0]);
    assert.equal(response.status, 405);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("DELETE request to allowed path returns 405", async () => {
  const restoreFetch = mockFetch(() => {
    assert.fail("fetch should not be called for DELETE requests");
    return new Response();
  });

  const server = await startServer();
  try {
    const response = await request(server, "DELETE", ALLOWED_PATHS[0]);
    assert.equal(response.status, 405);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("malformed form body is forwarded", async () => {
  let receivedBody = "";
  const restoreFetch = mockFetch((url, init) => {
    receivedBody = (init?.body as string) ?? "";
    return new Response("OK", { status: 200 });
  });

  const server = await startServer();
  try {
    const address = server.address() as AddressInfo;
    const baseURL = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${baseURL}/api/payments/callbacks/success`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "not-valid-encoded%%%",
      redirect: "manual",
    });

    assert.equal(response.status, 200);
    assert.ok(receivedBody.length > 0, "body should be forwarded");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("empty body on allowed path is forwarded", async () => {
  let receivedBody: string | undefined = undefined;
  const restoreFetch = mockFetch((url, init) => {
    receivedBody = init?.body as string | undefined;
    return new Response("OK", { status: 200 });
  });

  const server = await startServer();
  try {
    const response = await request(server, "POST", ALLOWED_PATHS[0]);
    assert.equal(response.status, 200);
    assert.equal(receivedBody ?? "", "");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("target server error propagates status", async () => {
  const restoreFetch = mockFetch((url) => {
    if (url.includes("localhost:5000")) {
      return new Response("Internal Server Error", { status: 500 });
    }
    return new Response("OK", { status: 200 });
  });

  const server = await startServer();
  try {
    const response = await request(server, "POST", ALLOWED_PATHS[0], { tran_id: "X" });
    assert.equal(response.status, 500);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});

test("target server unreachable returns 502", async () => {
  const restoreFetch = mockFetch(async (url) => {
    if (url.includes("localhost:5000")) {
      throw new Error("connect ECONNREFUSED");
    }
    return new Response("OK", { status: 200 });
  });

  const server = await startServer();
  try {
    const response = await request(server, "POST", ALLOWED_PATHS[0], { tran_id: "X" });
    assert.equal(response.status, 502);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    restoreFetch();
  }
});
