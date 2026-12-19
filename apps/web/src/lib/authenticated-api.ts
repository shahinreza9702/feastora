"use client";

import { authClient } from "./auth-client";

const apiBaseURL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";

export async function authenticatedApiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!path.startsWith("/")) {
    throw new Error("Authenticated API paths must start with /");
  }

  const { data, error } = await authClient.token();
  if (error || !data?.token) {
    throw new Error(error?.message ?? "Unable to obtain an access token");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${data.token}`);

  const response = await fetch(
    `${apiBaseURL.replace(/\/$/, "")}${path}`,
    { ...init, headers },
  );
  if (!response.ok) {
    const result = (await response.json()) as { message?: unknown };
    const message =
      typeof result.message === "string"
        ? result.message
        : `Authenticated API request failed (${response.status})`;
    throw new Error(message);
  }
  return response;
}
