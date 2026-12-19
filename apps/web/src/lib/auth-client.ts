"use client";

import { createAuthClient } from "better-auth/react";
import { adminClient, jwtClient } from "better-auth/client/plugins";
import { createAccessControl } from "better-auth/plugins";

const apiBaseURL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api"
).replace(/\/api\/?$/, "");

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
const accessControl = createAccessControl(statements);
const roles = {
  CUSTOMER: accessControl.newRole({ user: [], session: [] }),
  MANAGER: accessControl.newRole({ user: [], session: [] }),
  ADMIN: accessControl.newRole({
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
};

export const authClient = createAuthClient({
  baseURL: apiBaseURL,
  basePath: "/api/auth",
  fetchOptions: { credentials: "include" },
  plugins: [
    adminClient({
      ac: accessControl,
      roles,
    }),
    jwtClient(),
  ],
});

export type AppRole = "CUSTOMER" | "MANAGER" | "ADMIN";

export function dashboardPathForRole(role: unknown): string {
  switch (role) {
    case "CUSTOMER":
      return "/dashboard/customer";
    case "MANAGER":
      return "/dashboard/manager";
    case "ADMIN":
      return "/dashboard/admin";
    default:
      return "/unauthorized";
  }
}

export function isAppRole(value: unknown): value is AppRole {
  return value === "CUSTOMER" || value === "MANAGER" || value === "ADMIN";
}
