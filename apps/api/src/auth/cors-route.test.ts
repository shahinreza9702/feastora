import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../app.ts";

const LOCAL_ORIGIN = "http://localhost:3000";
const PRODUCTION_ORIGIN = "https://feastora-web-alpha.vercel.app";
const UNKNOWN_ORIGIN = "https://evil.example";

test("CORS allowlist handles localhost, production frontend, unknown origins, and Better Auth preflight", async () => {
  const oldWebOrigin = process.env.WEB_ORIGIN;
  const server = app.listen(0);

  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const address = server.address() as AddressInfo;
  const baseURL = `http://127.0.0.1:${address.port}`;

  try {
    process.env.WEB_ORIGIN = `${PRODUCTION_ORIGIN},${LOCAL_ORIGIN}`;

    for (const origin of [LOCAL_ORIGIN, PRODUCTION_ORIGIN]) {
      const response = await fetch(`${baseURL}/api/auth/config`, {
        headers: { Origin: origin },
      });
      assert.equal(response.status, 200);
      assert.equal(
        response.headers.get("access-control-allow-origin"),
        origin,
        `exact Access-Control-Allow-Origin for ${origin}`,
      );
      assert.equal(
        response.headers.get("access-control-allow-credentials"),
        "true",
        "credentials enabled",
      );
      assert.match(
        response.headers.get("vary") ?? "",
        /Origin/i,
        "responses vary by Origin",
      );
    }

    const unknown = await fetch(`${baseURL}/api/auth/config`, {
      headers: { Origin: UNKNOWN_ORIGIN },
    });
    assert.equal(unknown.status, 200);
    assert.equal(
      unknown.headers.get("access-control-allow-origin"),
      null,
      "unknown origin is not reflected",
    );
    assert.notEqual(
      unknown.headers.get("access-control-allow-origin"),
      "*",
      "no wildcard origin",
    );
    assert.equal(
      unknown.headers.get("access-control-allow-credentials"),
      null,
      "credentials header not sent to unknown origin",
    );

    for (const origin of [LOCAL_ORIGIN, PRODUCTION_ORIGIN]) {
      const preflight = await fetch(
        `${baseURL}/api/auth/sign-in/email`,
        {
          method: "OPTIONS",
          headers: {
            Origin: origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers":
              "content-type,authorization,x-user-agent",
          },
        },
      );
      assert.equal(preflight.status, 204);
      assert.equal(
        preflight.headers.get("access-control-allow-origin"),
        origin,
      );
      assert.equal(
        preflight.headers.get("access-control-allow-credentials"),
        "true",
      );
      assert.match(
        preflight.headers.get("access-control-allow-methods") ?? "",
        /POST/,
      );
      const allowedHeaders = (
        preflight.headers.get("access-control-allow-headers") ?? ""
      ).toLowerCase();
      assert.match(allowedHeaders, /content-type/);
      assert.match(allowedHeaders, /authorization/);
      assert.match(allowedHeaders, /x-user-agent/);
    }

    const unknownPreflight = await fetch(
      `${baseURL}/api/auth/get-session`,
      {
        method: "OPTIONS",
        headers: {
          Origin: UNKNOWN_ORIGIN,
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "content-type",
        },
      },
    );
    assert.equal(
      unknownPreflight.headers.get("access-control-allow-origin"),
      null,
      "unknown origin preflight receives no allow-origin header",
    );
    assert.notEqual(
      unknownPreflight.headers.get("access-control-allow-origin"),
      "*",
    );
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    if (oldWebOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = oldWebOrigin;
  }
});
