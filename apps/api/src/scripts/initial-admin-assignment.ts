export const INITIAL_ADMIN_EMAIL = "shahinr9702@gmail.com";

export interface AdminAccount {
  id: string;
  role?: string;
  emailVerified: boolean;
}

export interface AdminAssignmentStore {
  findByEmail(email: string): Promise<AdminAccount | null>;
  setAdminRole(id: string): Promise<boolean>;
  getRole(id: string): Promise<string | undefined>;
}

export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function assignInitialAdminRole(
  email: string,
  store: AdminAssignmentStore,
): Promise<{ changed: boolean }> {
  const normalizedEmail = normalizeAdminEmail(email);
  if (normalizedEmail !== INITIAL_ADMIN_EMAIL) {
    throw new Error("Initial admin assignment is restricted to its configured account");
  }

  const account = await store.findByEmail(normalizedEmail);
  if (!account) {
    throw new Error(
      "Target account not found; provision a verified bootstrap account through a trusted process",
    );
  }
  if (!account.emailVerified) {
    throw new Error(
      "Target account email must be verified through a trusted process before assigning admin",
    );
  }

  let changed = false;
  if (account.role !== "ADMIN") {
    if (!(await store.setAdminRole(account.id))) {
      throw new Error("Target account changed before its role could be assigned");
    }
    changed = true;
  }

  if ((await store.getRole(account.id)) !== "ADMIN") {
    throw new Error("Administrator role verification failed");
  }
  return { changed };
}
