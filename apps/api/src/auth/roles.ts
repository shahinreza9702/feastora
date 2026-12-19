import { createAccessControl } from "better-auth/plugins";

const statements = {
  user: [
    "create",
    "list",
    "set-role",
    "ban",
    "impersonate",
    "impersonate-admins",
    "delete",
    "set-password",
    "set-email",
    "set-phone",
    "get",
    "update",
  ],
  session: ["list", "revoke", "delete"],
} as const;

export const authAccessControl = createAccessControl(statements);

export const authRoles = {
  CUSTOMER: authAccessControl.newRole({ user: [], session: [] }),
  MANAGER: authAccessControl.newRole({ user: [], session: [] }),
  ADMIN: authAccessControl.newRole({
    user: [
      "create",
      "list",
      "set-role",
      "ban",
      "impersonate",
      "delete",
      "set-password",
      "set-email",
      "set-phone",
      "get",
      "update",
    ],
    session: ["list", "revoke", "delete"],
  }),
} as const;

export const AUTH_ROLE_NAMES = ["CUSTOMER", "MANAGER", "ADMIN"] as const;
export type AuthRole = (typeof AUTH_ROLE_NAMES)[number];

export function isAuthRole(value: unknown): value is AuthRole {
  return AUTH_ROLE_NAMES.some((role) => role === value);
}
