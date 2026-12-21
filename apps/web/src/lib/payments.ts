import { authenticatedApiFetch } from "./authenticated-api";

export type PaymentStatus =
  | "INITIATED"
  | "PENDING"
  | "SUCCESS"
  | "FAILED"
  | "CANCELLED";

export interface PaymentRecord {
  _id: string;
  bookingId: string;
  customerId: string;
  transactionId: string;
  provider: "SSLCOMMERZ";
  amount: number;
  currency: "BDT";
  paymentStatus: PaymentStatus;
  gatewayStatus: string;
  gatewayValidationId: string;
  gatewayTransactionId: string;
  failureReason: string;
  initiatedAt: string;
  validatedAt?: string;
  processedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  booking?: {
    _id: string;
    bookingReference: string;
    status?: string;
    event: { title: string; startsAt: string };
    packageSnapshot: { name: string };
    totalAmount?: number;
    currency?: "BDT";
    paymentStatus?: string;
  } | null;
  customer?: { name: string; email: string } | null;
  manager?: { name: string; email: string } | null;
}

export interface PaymentList {
  items: PaymentRecord[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export async function paymentApiJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await authenticatedApiFetch(`/payments${path}`, init);
  const result = (await response.json()) as {
    success?: unknown;
    data?: T;
    message?: unknown;
  };
  if (result.success !== true || result.data === undefined) {
    throw new Error(
      typeof result.message === "string"
        ? result.message
        : "The API returned an invalid response",
    );
  }
  return result.data;
}

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  INITIATED: "Initiated",
  PENDING: "Pending",
  SUCCESS: "Successful",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export function paymentStatusLabel(status: string): string {
  return paymentStatusLabels[status as PaymentStatus] ?? status;
}
