import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import test from "node:test";
import app from "../../app.ts";
import {
  aiChatRequestSchema,
  answerCustomerChat,
  AssistantUnavailableError,
  type AssistantCatalogPackage,
  type AssistantPlanInput,
} from "./ai-assistant.service.ts";
import { createAiChatRateLimit } from "./ai.routes.ts";
import { generateAssistantPlan } from "./gemini.service.ts";

const catalog: AssistantCatalogPackage[] = [
  {
    id: "package-one",
    name: "Garden Feast",
    description: "Seasonal dishes for gatherings.",
    pricePerPerson: 1234.56,
    minimumGuests: 25,
    categoryName: "Buffet",
    menuItems: [
      { name: "Roasted vegetables", foodCategory: "Main Course" },
    ],
  },
  {
    id: "package-two",
    name: "Family Table",
    description: "A familiar menu for family events.",
    pricePerPerson: 1800,
    minimumGuests: 50,
    categoryName: "Family",
    menuItems: [{ name: "Chicken pilaf", foodCategory: "Main Course" }],
  },
];

test("customer chat uses a mocked Gemini plan and returns database package facts", async () => {
  let receivedInput: AssistantPlanInput | undefined;
  const result = await answerCustomerChat(
    [{ role: "user", content: "Recommend a package for 100 guests" }],
    {
      async findPackages(query, guestCount) {
        assert.match(query, /100 guests/);
        assert.equal(guestCount, 100);
        return catalog;
      },
      async generatePlan(input) {
        receivedInput = input;
        return { intent: "recommendations", packageIds: ["package-one"] };
      },
    },
  );

  assert.equal(receivedInput?.catalog[0]?.name, "Garden Feast");
  assert.equal(receivedInput?.catalog[0]?.pricePerPerson, 1234.56);
  assert.equal(result.packages[0]?.name, "Garden Feast");
  assert.equal(result.packages[0]?.estimatedTotal, 123456);
  assert.equal(result.guestCount, 100);
  assert.match(result.reply, /not a booking quote/);
});

test("assistant filters unknown package IDs and does not invent package details", async () => {
  const result = await answerCustomerChat(
    [{ role: "user", content: "What is in the Atlantis package?" }],
    {
      async findPackages() {
        return [];
      },
      async generatePlan() {
        return {
          intent: "package_details",
          packageIds: ["invented-package-id"],
        };
      },
    },
  );

  assert.deepEqual(result.packages, []);
  assert.match(result.reply, /couldn't identify that package/);
  assert.doesNotMatch(result.reply, /Atlantis/);
});

test("assistant compares only packages returned by the catalog repository", async () => {
  const result = await answerCustomerChat(
    [{ role: "user", content: "Compare the available packages" }],
    {
      async findPackages() {
      return catalog;
      },
      async generatePlan() {
        return {
          intent: "comparison",
          packageIds: ["package-two", "not-from-catalog"],
        };
      },
    },
  );

  assert.deepEqual(
    result.packages.map((item) => item.name),
    ["Family Table"],
  );
});

test("conversation validation rejects invalid and excessively long requests", () => {
  assert.equal(aiChatRequestSchema.safeParse({ messages: [] }).success, false);
  assert.equal(
    aiChatRequestSchema.safeParse({
      messages: [{ role: "user", content: "x".repeat(1001) }],
    }).success,
    false,
  );
  assert.equal(
    aiChatRequestSchema.safeParse({
      messages: [{ role: "user", content: "Question" }, { role: "assistant", content: "Answer" }],
    }).success,
    false,
  );
});

test("assistant redacts personal data before invoking the Gemini planner", async () => {
  let receivedInput: AssistantPlanInput | undefined;
  await answerCustomerChat(
    [
      {
        role: "user",
        content:
          "Recommend for 100 guests; email me@example.test, call +1 415 555 1212. Bearer abc.def",
      },
    ],
    {
      async findPackages() {
        return catalog.map((item, index) =>
          index === 0
            ? {
                ...item,
                menuItems: [
                  {
                    ...item.menuItems[0]!,
                    foodCategory: "555-010-9988",
                  },
                ],
              }
            : item,
        );
      },
      async generatePlan(input) {
        receivedInput = input;
        return { intent: "recommendations", packageIds: [] };
      },
    },
  );

  const promptMessage = receivedInput?.messages[0]?.content ?? "";
  assert.doesNotMatch(promptMessage, /me@example\.test|415 555 1212|abc\.def/);
  assert.match(promptMessage, /\[redacted/);
  assert.equal(
    receivedInput?.catalog[0]?.menuItems[0]?.foodCategory,
    "[redacted number]",
  );
});

test("missing Gemini configuration and provider failures return a safe unavailable error", async () => {
  const planInput: AssistantPlanInput = {
    messages: [{ role: "user", content: "Recommend a package" }],
    catalog,
  };
  await assert.rejects(
    generateAssistantPlan(planInput, ""),
    AssistantUnavailableError,
  );
  await assert.rejects(
    answerCustomerChat(planInput.messages, {
      async findPackages() {
        return catalog;
      },
      async generatePlan() {
        throw new AssistantUnavailableError();
      },
    }),
    AssistantUnavailableError,
  );
});

test("AI endpoint validates requests before attempting authentication", async (context) => {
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
  const response = await fetch(`http://127.0.0.1:${address.port}/api/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [] }),
  });

  assert.equal(response.status, 400);
});

test("AI request limiter blocks excess requests", async (context) => {
  const limitedApp = express();
  limitedApp.set("trust proxy", 1);
  limitedApp.post("/", createAiChatRateLimit(2), (_req, res) => {
    res.json({ success: true });
  });
  const server = limitedApp.listen(0);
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
  const url = `http://127.0.0.1:${address.port}/`;
  const statuses: number[] = [];

  for (let index = 0; index < 3; index += 1) {
    statuses.push((await fetch(url, { method: "POST" })).status);
  }
  assert.deepEqual(statuses, [200, 200, 429]);
});
