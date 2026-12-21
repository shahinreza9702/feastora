import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import app from "../../app.ts";
import { contactSubmissionSchema } from "./contact.routes.ts";

test("contact submissions validate required fields and enum subjects", () => {
  const valid = contactSubmissionSchema.safeParse({
    name: "Nadia Rahman",
    email: "nadia@example.com",
    phone: "+8801712345678",
    subject: "PARTNER",
    message: "I would like to discuss catering for a corporate event.",
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.subject, "PARTNER");
    assert.equal(valid.data.email, "nadia@example.com");
  }

  assert.equal(
    contactSubmissionSchema.safeParse({
      name: "N",
      email: "not-an-email",
      message: "short",
      subject: "UNKNOWN",
    }).success,
    false,
  );
});

test("contact endpoint rejects malformed payloads before touching the database", async (context) => {
  const server = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  context.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );

  const address = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${address.port}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "N",
      email: "invalid",
      message: "short",
    }),
  });
  assert.equal(response.status, 400);
  const payload = (await response.json()) as { success: boolean; errors?: unknown[] };
  assert.equal(payload.success, false);
  assert.ok(Array.isArray(payload.errors) && payload.errors.length > 0);
});
