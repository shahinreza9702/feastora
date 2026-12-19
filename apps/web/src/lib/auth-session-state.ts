export type AuthSessionStatus =
  | "loading"
  | "authenticated"
  | "unauthenticated"
  | "error";

export function resolveAuthSessionStatus(input: {
  isPending: boolean;
  hasSession: boolean;
  hasError: boolean;
  timedOut: boolean;
}): AuthSessionStatus {
  if (input.hasSession) return "authenticated";
  if (input.hasError || input.timedOut) return "error";
  if (input.isPending) return "loading";
  return "unauthenticated";
}
