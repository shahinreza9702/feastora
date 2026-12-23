import assert from "node:assert/strict";
import test from "node:test";
import { resolveAuthSessionStatus } from "./auth-session-state.ts";

test("session resolution distinguishes loading, authenticated, and unauthenticated states", () => {
  assert.equal(
    resolveAuthSessionStatus({
      isPending: true,
      hasSession: false,
      hasError: false,
      timedOut: false,
    }),
    "loading",
  );
  assert.equal(
    resolveAuthSessionStatus({
      isPending: false,
      hasSession: true,
      hasError: false,
      timedOut: false,
    }),
    "authenticated",
  );
  assert.equal(
    resolveAuthSessionStatus({
      isPending: false,
      hasSession: false,
      hasError: false,
      timedOut: false,
    }),
    "unauthenticated",
  );
});

test("session errors and timeouts leave loading and expose recovery state", () => {
  for (const reason of ["error", "timeout"] as const) {
    assert.equal(
      resolveAuthSessionStatus({
        isPending: true,
        hasSession: false,
        hasError: reason === "error",
        timedOut: reason === "timeout",
      }),
      "error",
    );
  }
});
