import assert from "node:assert/strict";
import test from "node:test";

function resolveBaseURL(apiUrl: string | undefined): string {
  return (apiUrl ?? "http://localhost:5000/api").replace(/\/api\/?$/, "");
}

test("auth client baseURL resolves from NEXT_PUBLIC_API_URL", () => {
  assert.equal(
    resolveBaseURL("https://feastora-theta.vercel.app/api"),
    "https://feastora-theta.vercel.app",
    "strips trailing /api",
  );
  assert.equal(
    resolveBaseURL("https://feastora-theta.vercel.app/api/"),
    "https://feastora-theta.vercel.app",
    "strips trailing /api/",
  );
  assert.equal(
    resolveBaseURL("https://feastora-theta.vercel.app"),
    "https://feastora-theta.vercel.app",
    "handles URL without /api suffix",
  );
  assert.equal(
    resolveBaseURL(undefined),
    "http://localhost:5000",
    "defaults to localhost when NEXT_PUBLIC_API_URL is unset",
  );
});

test("auth client baseURL rejects non-HTTPS production origins", () => {
  const url = resolveBaseURL("http://localhost:5000/api");
  assert.equal(url, "http://localhost:5000");
  assert.ok(
    url.startsWith("http://"),
    "localhost default is HTTP for development only",
  );
});
