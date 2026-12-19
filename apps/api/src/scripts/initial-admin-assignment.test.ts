import assert from "node:assert/strict";
import test from "node:test";
import {
  assignInitialAdminRole,
  INITIAL_ADMIN_EMAIL,
  type AdminAssignmentStore,
} from "./initial-admin-assignment.ts";

function createStore(accounts: Array<{
  id: string;
  email: string;
  role: string;
  emailVerified: boolean;
}>) {
  let updates = 0;
  const store: AdminAssignmentStore = {
    async findByEmail(email) {
      const account = accounts.find((item) => item.email === email);
      return account
        ? {
            id: account.id,
            role: account.role,
            emailVerified: account.emailVerified,
          }
        : null;
    },
    async setAdminRole(id) {
      const account = accounts.find((item) => item.id === id);
      if (!account) return false;
      account.role = "ADMIN";
      updates += 1;
      return true;
    },
    async getRole(id) {
      return accounts.find((item) => item.id === id)?.role;
    },
  };
  return { store, accounts, get updates() { return updates; } };
}

test("initial administrator assignment normalizes the exact target email", async () => {
  const database = createStore([
    { id: "target", email: INITIAL_ADMIN_EMAIL, role: "CUSTOMER", emailVerified: true },
    { id: "other", email: "other@example.test", role: "MANAGER", emailVerified: true },
  ]);

  const result = await assignInitialAdminRole(
    ` ${INITIAL_ADMIN_EMAIL.toUpperCase()} `,
    database.store,
  );

  assert.deepEqual(result, { changed: true });
  assert.equal(database.accounts[0]?.role, "ADMIN");
  assert.equal(database.accounts[1]?.role, "MANAGER");
  assert.equal(database.updates, 1);
});

test("initial administrator assignment is idempotent", async () => {
  const database = createStore([
    { id: "target", email: INITIAL_ADMIN_EMAIL, role: "CUSTOMER", emailVerified: true },
  ]);

  await assignInitialAdminRole(INITIAL_ADMIN_EMAIL, database.store);
  const result = await assignInitialAdminRole(INITIAL_ADMIN_EMAIL, database.store);

  assert.deepEqual(result, { changed: false });
  assert.equal(database.accounts[0]?.role, "ADMIN");
  assert.equal(database.updates, 1);
});

test("initial administrator assignment rejects other accounts before querying", async () => {
  let queried = false;
  const store: AdminAssignmentStore = {
    async findByEmail() {
      queried = true;
      return null;
    },
    async setAdminRole() {
      return false;
    },
    async getRole() {
      return undefined;
    },
  };

  await assert.rejects(
    assignInitialAdminRole("other@example.test", store),
    /restricted to its configured account/,
  );
  assert.equal(queried, false);
});

test("initial administrator assignment rejects an unverified public signup", async () => {
  const database = createStore([
    { id: "target", email: INITIAL_ADMIN_EMAIL, role: "CUSTOMER", emailVerified: false },
  ]);
  await assert.rejects(
    assignInitialAdminRole(INITIAL_ADMIN_EMAIL, database.store),
    /must be verified through a trusted process/,
  );
  assert.equal(database.accounts[0]?.role, "CUSTOMER");
  assert.equal(database.updates, 0);
});

test("missing initial administrator account reports registration is required", async () => {
  const database = createStore([]);
  await assert.rejects(
    assignInitialAdminRole(INITIAL_ADMIN_EMAIL, database.store),
    /provision a verified bootstrap account/,
  );
  assert.equal(database.updates, 0);
});
