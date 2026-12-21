import { authenticatedApiFetch } from "./authenticated-api";

export interface DashboardTrendPoint {
  date: string;
  value: number;
}

export interface DashboardMonthlyRevenuePoint {
  month: string;
  revenue: number;
  transactions: number;
}

export interface DashboardPopularPackage {
  _id?: string;
  name: string;
  bookings: number;
}

export interface DashboardManagerBookings {
  managerId: string;
  name: string;
  email: string;
  bookings: number;
  confirmed: number;
  completed: number;
}

export interface DashboardBookingSummary {
  _id: string;
  bookingReference: string;
  packageSnapshot: { name: string };
  customerContact?: { name: string; email: string };
  event: { title: string; startsAt: string };
  status: string;
  progressStatus: string;
  totalAmount: number;
  currency: string;
  createdAt: string;
}

export interface DashboardPaymentSummary {
  _id: string;
  bookingId: string;
  transactionId: string;
  amount: number;
  currency: string;
  paymentStatus: string;
  createdAt: string;
}

export interface DashboardRecentUser {
  _id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface DashboardOverviewData {
  role: "CUSTOMER" | "MANAGER" | "ADMIN";
  stats: Record<string, number>;
  charts: {
    bookingStatuses: Array<{ status: string; count: number }>;
    bookingTrends: DashboardTrendPoint[];
    revenueTrends?: DashboardTrendPoint[];
    monthlyRevenue?: DashboardMonthlyRevenuePoint[];
    popularPackages?: DashboardPopularPackage[];
    bookingsByManager?: DashboardManagerBookings[];
    userGrowth?: DashboardTrendPoint[];
    customerGrowth?: DashboardTrendPoint[];
    managerGrowth?: DashboardTrendPoint[];
  };
  recentBookings: DashboardBookingSummary[];
  recentPayments?: DashboardPaymentSummary[];
  recentUsers?: DashboardRecentUser[];
  upcomingBookings?: DashboardBookingSummary[];
  awaitingPayments?: DashboardBookingSummary[];
}

export interface AdminSalesPoint {
  date: string;
  sales: number;
  orders: number;
}

export interface AdminOverviewData {
  period: {
    from: string | null;
    to: string | null;
    year: number;
    month: number;
  };
  stats: {
    totalProducts: number;
    totalCustomers: number;
    totalManagers: number;
    totalBookings: number;
    completedEvents: number;
    awaitingPaymentBookings: number;
    newOrders: number;
    deliverySales: number;
    totalDeliveredSales: number;
    totalDeliveredOrders: number;
    paidDeliveredOrderCount: number;
    averageOrderValue: number;
    bestMonth: AdminSalesPoint | null;
    bestDay: AdminSalesPoint | null;
  };
  monthlySales: AdminSalesPoint[];
  dailySales: AdminSalesPoint[];
  monthlyReport: AdminSalesPoint[];
  dailyReport: AdminSalesPoint[];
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
