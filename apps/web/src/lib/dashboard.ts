import { authenticatedApiFetch } from "./authenticated-api";

export interface DashboardTrendPoint {
  date: string;
  value: number;
}

export interface DashboardOverviewData {
  role: "CUSTOMER" | "MANAGER" | "ADMIN";
  stats: Record<string, number>;
  charts: {
    bookingStatuses: Array<{ status: string; count: number }>;
    bookingTrends: DashboardTrendPoint[];
    revenueTrends?: DashboardTrendPoint[];
    popularPackages?: Array<{ name: string; bookings: number }>;
    userGrowth?: DashboardTrendPoint[];
    customerGrowth?: DashboardTrendPoint[];
    managerGrowth?: DashboardTrendPoint[];
  };
  recentBookings: Array<{
    _id: string;
    bookingReference: string;
    packageSnapshot: { name: string };
    event: { title: string; startsAt: string };
    status: string;
    progressStatus: string;
    totalAmount: number;
    currency: string;
    createdAt: string;
  }>;
  recentPayments?: Array<{
    _id: string;
    bookingId: string;
    transactionId: string;
    amount: number;
    currency: string;
    paymentStatus: string;
    createdAt: string;
  }>;
  recentUsers?: Array<{
    _id: string;
    name: string;
    email: string;
    role: string;
    createdAt: string;
  }>;
  upcomingBookings?: Array<{
    _id: string;
    bookingReference: string;
    packageSnapshot: { name: string };
    event: { title: string; startsAt: string };
    status: string;
    progressStatus: string;
    totalAmount: number;
    currency: string;
    createdAt: string;
  }>;
}

export async function dashboardApiJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await authenticatedApiFetch(path, init);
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
