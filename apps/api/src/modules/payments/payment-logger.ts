export function logPaymentCallback(
  message: string,
  details: Record<string, unknown> = {},
): void {
  const safeDetails: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    const lowerKey = key.toLowerCase();
    if (
      lowerKey.includes("password") ||
      lowerKey.includes("secret") ||
      lowerKey.includes("token") ||
      lowerKey.includes("key") ||
      lowerKey.includes("credential")
    ) {
      continue;
    }
    safeDetails[key] = value;
  }
  console.log(`[payment-callback] ${message}`, JSON.stringify(safeDetails));
}
