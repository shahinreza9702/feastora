import assert from "node:assert/strict";
import test from "node:test";
import { isSecureProductionOrigin } from "./environment.ts";

test("production auth origins require HTTPS and reject loopback hosts", () => {
  assert.equal(isSecureProductionOrigin("https://api.caterpro.example"), true);
  assert.equal(isSecureProductionOrigin("http://api.caterpro.example"), false);
  assert.equal(isSecureProductionOrigin("https://localhost:5000"), false);
  assert.equal(isSecureProductionOrigin("https://127.0.0.1:5000"), false);
  assert.equal(isSecureProductionOrigin("https://[::1]:5000"), false);
  assert.equal(isSecureProductionOrigin("https://api.caterpro.example/"), true);
});
