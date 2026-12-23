import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_WEB_ORIGIN,
  getAllowedWebOrigins,
  getTrustedOrigins,
  isAllowedWebOrigin,
  parseOriginList,
} from "./origins.ts";

const LOCAL_ORIGIN = "http://localhost:3000";
const PRODUCTION_ORIGIN = "https://feastora-web-alpha.vercel.app";

test("parseOriginList trims, filters empty entries, dedupes, and falls back", () => {
  assert.deepEqual(
    parseOriginList(` ${LOCAL_ORIGIN} , ${PRODUCTION_ORIGIN},, ${LOCAL_ORIGIN} `),
    [LOCAL_ORIGIN, PRODUCTION_ORIGIN],
  );
  assert.deepEqual(parseOriginList(undefined), [DEFAULT_WEB_ORIGIN]);
  assert.deepEqual(parseOriginList("   "), [DEFAULT_WEB_ORIGIN]);
});

test("WEB_ORIGIN allowlist supports both localhost and the production frontend", () => {
  const oldWebOrigin = process.env.WEB_ORIGIN;
  try {
    process.env.WEB_ORIGIN = `${LOCAL_ORIGIN},${PRODUCTION_ORIGIN}`;
    assert.deepEqual(getAllowedWebOrigins(), [
      LOCAL_ORIGIN,
      PRODUCTION_ORIGIN,
    ]);
    assert.equal(isAllowedWebOrigin(LOCAL_ORIGIN), true);
    assert.equal(isAllowedWebOrigin(PRODUCTION_ORIGIN), true);
    assert.equal(isAllowedWebOrigin("https://evil.example"), false);
    assert.equal(isAllowedWebOrigin("https://feastora-web-alpha.vercel.app.evil.example"), false);
  } finally {
    if (oldWebOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = oldWebOrigin;
  }
});

test("Better Auth trusted origins include both web origins and the API base URL only", () => {
  const oldWebOrigin = process.env.WEB_ORIGIN;
  try {
    process.env.WEB_ORIGIN = `${LOCAL_ORIGIN},${PRODUCTION_ORIGIN}`;
    const baseURL = "https://feastora-theta.vercel.app";
    const trusted = getTrustedOrigins(baseURL);
    assert.deepEqual(trusted, [
      LOCAL_ORIGIN,
      PRODUCTION_ORIGIN,
      baseURL,
    ]);
    assert.equal(trusted.includes("https://evil.example"), false);
    assert.equal(trusted.some((origin) => origin.includes("*")), false);
  } finally {
    if (oldWebOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = oldWebOrigin;
  }
});
