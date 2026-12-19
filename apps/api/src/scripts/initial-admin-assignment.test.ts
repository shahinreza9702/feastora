import assert from "node:assert/strict";
import test from "node:test";
import {
  assignInitialAdminRole,
  INITIAL_ADMIN_EMAIL,
  type AdminAssignmentStore,
} from "./initial-admin-assignment.ts";

function createStore(accounts: Array<{ id: string; email: string; role: string }>) {
  let updates = 0;
  const store: AdminAssignmentStore = {
    async findByEmail(email) {
      const account = accounts.find((item) => item.email === email);
      return account ? { id: account.id, role: account.role } : null;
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
    { id: "target", email: INITIAL_ADMIN_EMAIL, role: "CUSTOMER" },
    { id: "other", email: "other@example.test", role: "MANAGER" },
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
    { id: "target", email: INITIAL_ADMIN_EMAIL, role: "CUSTOMER" },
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

test("missing initial administrator account reports registration is required", async () => {
  const database = createStore([]);
  await assert.rejects(
    assignInitialAdminRole(INITIAL_ADMIN_EMAIL, database.store),
    /register it before assigning admin/,
  );
  assert.equal(database.updates, 0);
});
