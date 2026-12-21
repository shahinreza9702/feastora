import mongoose, { type PipelineStage } from "mongoose";
import { getAuthDatabase } from "../../auth/auth.ts";
import type { AuthenticatedUser } from "../../auth/auth.middleware.ts";
import { Booking } from "../../models/booking.model.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import { Payment } from "../../models/payment.model.ts";
import { dashboardRangeSchema } from "./dashboard.schemas.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const bookingStatuses = [
  "PENDING",
  "CONFIRMED",
  "REJECTED",
  "CANCELLED",
  "COMPLETED",
] as const;
const progressStatuses = [
  "NOT_STARTED",
  "PREPARATION",
  "IN_PROGRESS",
  "COMPLETED",
] as const;
const emptyFacet: PipelineStage.FacetPipelineStage[] = [
  { $match: { _id: { $exists: false } } },
];

export interface AnalyticsRange {
  from: Date;
  to: Date;
  toExclusive: Date;
}

interface StatusCount {
  _id: string;
  count: number;
}

interface ProgressCount {
  _id: string;
  count: number;
}

interface TrendCount {
  _id: string;
  count?: number;
  amount?: number;
}

interface PopularPackage {
  _id: mongoose.Types.ObjectId;
  name: string;
  bookings: number;
}

interface RecentTransaction {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  transactionId: string;
  amount: number;
  currency: string;
  paymentStatus: string;
  createdAt: Date;
}

interface RecentUser {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
}

interface RecentBooking {
  _id: mongoose.Types.ObjectId;
  bookingReference: string;
  packageSnapshot: { name: string };
  customerContact?: { name: string; email: string };
  event: { title: string; startsAt: Date };
  status: string;
  progressStatus: string;
  totalAmount: number;
  currency: string;
  createdAt: Date;
}

interface ManagerBookingGroup {
  _id: mongoose.Types.ObjectId;
  bookings: number;
  confirmed: number;
  completed: number;
}

interface MonthlyRevenueGroup {
  _id: string;
  revenue: number;
  transactions: number;
}

export interface MonthlyRevenuePoint {
  month: string;
  revenue: number;
  transactions: number;
}

interface BookingFacet {
  statuses: StatusCount[];
  progress: ProgressCount[];
  trends: TrendCount[];
  popularity: PopularPackage[];
  recent: RecentBooking[];
  upcoming: RecentBooking[];
  awaitingPayment: RecentBooking[];
  byManager: ManagerBookingGroup[];
  paidCounts: Array<{ paid: number; unpaidCompleted: number }>;
}

interface PaymentFacet {
  totals: Array<{ amount: number; count: number }>;
  pending: Array<{ amount: number; count: number }>;
  trends: TrendCount[];
  monthly: MonthlyRevenueGroup[];
  recent: RecentTransaction[];
}

interface UserFacet {
  roles: StatusCount[];
  growth: Array<{ _id: { role: string; date: string }; count: number }>;
  recent: RecentUser[];
}

export function parseAnalyticsRange(
  query: unknown,
  now = new Date(),
): AnalyticsRange {
  const parsed = dashboardRangeSchema.parse(query);
  const defaultTo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const to = parsed.to ? new Date(`${parsed.to}T00:00:00.000Z`) : defaultTo;
  const toExclusive = new Date(to);
  toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
  const from = parsed.from
    ? new Date(`${parsed.from}T00:00:00.000Z`)
    : new Date(toExclusive.getTime() - 30 * DAY_MS);

  if (from > to || toExclusive.getTime() - from.getTime() > 366 * DAY_MS) {
    throw new RangeError("Analytics date range must be ordered and no longer than 366 days");
  }
  return { from, to, toExclusive };
}

function dateMatch(field: string, range: AnalyticsRange): Record<string, unknown> {
  return { [field]: { $gte: range.from, $lt: range.toExclusive } };
}

function dateGroup(field: string): PipelineStage.FacetPipelineStage {
  return {
    $group: {
      _id: {
        $dateToString: { format: "%Y-%m-%d", date: `$${field}`, timezone: "UTC" },
      },
      count: { $sum: 1 },
    },
  };
}

export function buildBookingOverviewPipeline(
  role: "CUSTOMER" | "MANAGER" | "ADMIN",
  userId: mongoose.Types.ObjectId,
  range: AnalyticsRange,
  now = new Date(),
): PipelineStage[] {
  const scope =
    role === "CUSTOMER"
      ? { customerId: userId }
      : role === "MANAGER"
        ? { managerId: userId }
        : {};
  const ranged = dateMatch("createdAt", range);
  const pipeline: PipelineStage[] = [
    { $match: scope },
    {
      $lookup: {
        from: Payment.collection.name,
        let: { bookingId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$bookingId", "$$bookingId"] },
              paymentStatus: "SUCCESS",
            },
          },
          { $limit: 1 },
        ],
        as: "verifiedPayments",
      },
    },
    {
      $facet: {
        statuses: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
        progress: [{ $group: { _id: "$progressStatus", count: { $sum: 1 } } }],
        trends: [
          { $match: ranged },
          dateGroup("createdAt"),
          { $sort: { _id: 1 } },
        ],
        popularity: [
          {
            $match: {
              ...ranged,
              status: { $in: ["CONFIRMED", "COMPLETED"] },
            },
          },
          {
            $group: {
              _id: "$packageId",
              name: { $first: "$packageSnapshot.name" },
              bookings: { $sum: 1 },
            },
          },
          { $sort: { bookings: -1, name: 1 } },
          { $limit: 5 },
        ],
        recent: [
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $project: {
              bookingReference: 1,
              packageSnapshot: 1,
              "customerContact.name": 1,
              "customerContact.email": 1,
              "event.title": 1,
              "event.startsAt": 1,
              status: 1,
              progressStatus: 1,
              totalAmount: 1,
              currency: 1,
              createdAt: 1,
            },
          },
        ],
        upcoming:
          role === "CUSTOMER"
            ? [
                {
                  $match: {
                    status: "CONFIRMED",
                    "event.startsAt": { $gte: now },
                  },
                },
                { $sort: { "event.startsAt": 1 } },
                { $limit: 5 },
                {
                  $project: {
                    bookingReference: 1,
                    packageSnapshot: 1,
                    "event.title": 1,
                    "event.startsAt": 1,
                    status: 1,
                    progressStatus: 1,
                    totalAmount: 1,
                    currency: 1,
                    createdAt: 1,
                  },
                },
              ]
            : emptyFacet,
        awaitingPayment: [
          {
            $match: {
              status: "COMPLETED",
              verifiedPayments: { $size: 0 },
            },
          },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $project: {
              bookingReference: 1,
              packageSnapshot: 1,
              "customerContact.name": 1,
              "customerContact.email": 1,
              "event.title": 1,
              "event.startsAt": 1,
              status: 1,
              progressStatus: 1,
              totalAmount: 1,
              currency: 1,
              createdAt: 1,
            },
          },
        ],
        byManager: [
          {
            $group: {
              _id: "$managerId",
              bookings: { $sum: 1 },
              confirmed: {
                $sum: { $cond: [{ $eq: ["$status", "CONFIRMED"] }, 1, 0] },
              },
              completed: {
                $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] },
              },
            },
          },
          { $sort: { bookings: -1, _id: 1 } },
          { $limit: 8 },
        ],
        paidCounts: [
          {
            $group: {
              _id: null,
              paid: {
                $sum: {
                  $cond: [
                    { $gt: [{ $size: "$verifiedPayments" }, 0] },
                    1,
                    0,
                  ],
                },
              },
              unpaidCompleted: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$status", "COMPLETED"] },
                        { $eq: [{ $size: "$verifiedPayments" }, 0] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          { $project: { _id: 0, paid: 1, unpaidCompleted: 1 } },
        ],
      },
    },
  ];
  return pipeline;
}

export function monthlyRevenueWindow(now = new Date()): {
  start: Date;
  end: Date;
} {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1),
  );
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  return { start, end };
}

function monthlyRevenueStages(now: Date): PipelineStage.FacetPipelineStage[] {
  const { start, end } = monthlyRevenueWindow(now);
  return [
    {
      $match: {
        paymentStatus: "SUCCESS",
        validatedAt: { $gte: start, $lt: end },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: {
            format: "%Y-%m",
            date: "$validatedAt",
            timezone: "UTC",
          },
        },
        revenue: { $sum: "$amount" },
        transactions: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ];
}

export function buildMonthlyRevenuePipeline(
  range: AnalyticsRange,
  filter: Record<string, unknown>,
): PipelineStage[] {
  return [
    {
      $match: {
        currency: "BDT",
        paymentStatus: "SUCCESS",
        ...dateMatch("validatedAt", range),
        ...filter,
      },
    },
    {
      $group: {
        _id: {
          $dateToString: {
            format: "%Y-%m",
            date: "$validatedAt",
            timezone: "UTC",
          },
        },
        revenue: { $sum: "$amount" },
        transactions: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ];
}

export function buildPaymentOverviewPipeline(
  range: AnalyticsRange,
  filter: Record<string, unknown>,
  now = new Date(),
): PipelineStage[] {
  const pipeline: PipelineStage[] = [
    { $match: { currency: "BDT", paymentStatus: { $in: ["SUCCESS", "INITIATED", "PENDING"] }, ...filter } },
  ];
  pipeline.push({
    $facet: {
      totals: [
        { $match: { paymentStatus: "SUCCESS" } },
        { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
        { $project: { _id: 0, amount: 1, count: 1 } },
      ],
      pending: [
        { $match: { paymentStatus: { $in: ["INITIATED", "PENDING"] } } },
        { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
        { $project: { _id: 0, amount: 1, count: 1 } },
      ],
      trends: [
        {
          $match: {
            paymentStatus: "SUCCESS",
            ...dateMatch("validatedAt", range),
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$validatedAt",
                timezone: "UTC",
              },
            },
            amount: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
      ],
      monthly: monthlyRevenueStages(now),
      recent: [
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
        {
          $project: {
            bookingId: 1,
            transactionId: 1,
            amount: 1,
            currency: 1,
            paymentStatus: 1,
            createdAt: 1,
          },
        },
      ],
    },
  });
  return pipeline;
}

export function buildManagerPaymentOverviewPipeline(
  managerId: mongoose.Types.ObjectId,
  range: AnalyticsRange,
  now = new Date(),
): PipelineStage[] {
  return [
    { $match: { managerId } },
    {
      $lookup: {
        from: Payment.collection.name,
        let: { bookingId: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$bookingId", "$$bookingId"] } } },
          {
            $match: {
              currency: "BDT",
              paymentStatus: { $in: ["SUCCESS", "INITIATED", "PENDING"] },
            },
          },
        ],
        as: "payments",
      },
    },
    { $unwind: "$payments" },
    { $replaceRoot: { newRoot: "$payments" } },
    {
      $facet: {
        totals: [
          { $match: { paymentStatus: "SUCCESS" } },
          { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
          { $project: { _id: 0, amount: 1, count: 1 } },
        ],
        pending: [
          { $match: { paymentStatus: { $in: ["INITIATED", "PENDING"] } } },
          { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
          { $project: { _id: 0, amount: 1, count: 1 } },
        ],
        trends: [
          {
            $match: {
              paymentStatus: "SUCCESS",
              ...dateMatch("validatedAt", range),
            },
          },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$validatedAt",
                  timezone: "UTC",
                },
              },
              amount: { $sum: "$amount" },
            },
          },
          { $sort: { _id: 1 } },
        ],
        monthly: monthlyRevenueStages(now),
        recent: [
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $project: {
              bookingId: 1,
              transactionId: 1,
              amount: 1,
              currency: 1,
              paymentStatus: 1,
              createdAt: 1,
            },
          },
        ],
      },
    },
  ];
}

function buildUserOverviewPipeline(range: AnalyticsRange): PipelineStage[] {
  return [
    { $match: { role: { $in: ["CUSTOMER", "MANAGER", "ADMIN"] } } },
    {
      $facet: {
        roles: [{ $group: { _id: "$role", count: { $sum: 1 } } }],
        growth: [
          { $match: dateMatch("createdAt", range) },
          {
            $group: {
              _id: {
                role: "$role",
                date: {
                  $dateToString: {
                    format: "%Y-%m-%d",
                    date: "$createdAt",
                    timezone: "UTC",
                  },
                },
              },
              count: { $sum: 1 },
            },
          },
          { $sort: { "_id.date": 1 } },
        ],
        recent: [
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          { $project: { name: 1, email: 1, role: 1, createdAt: 1 } },
        ],
      },
    },
  ];
}

function completeTrend(
  rows: TrendCount[],
  range: AnalyticsRange,
  field: "count" | "amount",
): Array<{ date: string; value: number }> {
  const values = new Map(rows.map((row) => [row._id, row[field] ?? 0]));
  const result: Array<{ date: string; value: number }> = [];
  for (
    let timestamp = range.from.getTime();
    timestamp < range.toExclusive.getTime();
    timestamp += DAY_MS
  ) {
    const date = new Date(timestamp).toISOString().slice(0, 10);
    result.push({ date, value: values.get(date) ?? 0 });
  }
  return result;
}

function countByStatus(
  rows: StatusCount[],
  statuses: readonly string[],
): Record<string, number> {
  const counts = new Map(rows.map(({ _id, count }) => [_id, count]));
  return Object.fromEntries(statuses.map((status) => [status, counts.get(status) ?? 0]));
}

function completeMonthlyRevenue(
  rows: MonthlyRevenueGroup[],
  now: Date,
): MonthlyRevenuePoint[] {
  const values = new Map(rows.map((row) => [row._id, row]));
  const { start } = monthlyRevenueWindow(now);
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1),
    );
    const month = date.toISOString().slice(0, 7);
    const row = values.get(month);
    return {
      month,
      revenue: roundMoney(row?.revenue ?? 0),
      transactions: row?.transactions ?? 0,
    };
  });
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function single<T>(rows: T[]): T | undefined {
  return rows[0];
}

export async function getDashboardOverview(
  user: AuthenticatedUser,
  range: AnalyticsRange,
  now = new Date(),
): Promise<Record<string, unknown>> {
  const userId = new mongoose.Types.ObjectId(user.id);
  const bookingPipeline = buildBookingOverviewPipeline(
    user.role,
    userId,
    range,
    now,
  );
  const [bookingFacets] = await Booking.aggregate<BookingFacet>(bookingPipeline);
  const bookings = bookingFacets ?? {
    statuses: [],
    progress: [],
    trends: [],
    popularity: [],
    recent: [],
    upcoming: [],
    awaitingPayment: [],
    byManager: [],
    paidCounts: [],
  };
  const [payments] =
    user.role === "MANAGER"
      ? await Booking.aggregate<PaymentFacet>(
          buildManagerPaymentOverviewPipeline(userId, range, now),
        )
      : await Payment.aggregate<PaymentFacet>(
          buildPaymentOverviewPipeline(
            range,
            user.role === "CUSTOMER" ? { customerId: userId } : {},
            now,
          ),
        );
  const paymentSummary = payments ?? {
    totals: [],
    pending: [],
    trends: [],
    monthly: [],
    recent: [],
  };
  const verifiedRevenue = roundMoney(single(paymentSummary.totals)?.amount ?? 0);
  const successfulTransactions = single(paymentSummary.totals)?.count ?? 0;
  const pendingPayments = roundMoney(single(paymentSummary.pending)?.amount ?? 0);
  const bookingTrends = completeTrend(bookings.trends, range, "count");
  const revenueTrends = completeTrend(paymentSummary.trends, range, "amount");
  const monthlyRevenue = completeMonthlyRevenue(paymentSummary.monthly ?? [], now);

  if (user.role === "CUSTOMER") {
    const counts = countByStatus(bookings.statuses, bookingStatuses);
    const progress = countByStatus(bookings.progress, progressStatuses);
    const paid = single(bookings.paidCounts);
    return {
      role: user.role,
      stats: {
        totalBookings: Object.values(counts).reduce((sum, count) => sum + count, 0),
        pendingRequests: counts.PENDING,
        pendingBookings: counts.PENDING,
        confirmedBookings: counts.CONFIRMED,
        preparationBookings: progress.PREPARATION,
        inProgressBookings: progress.IN_PROGRESS,
        completedEvents: counts.COMPLETED,
        completedBookings: counts.COMPLETED,
        cancelledOrRejectedBookings: counts.CANCELLED + counts.REJECTED,
        paidBookings: paid?.paid ?? 0,
        unpaidCompletedBookings: paid?.unpaidCompleted ?? 0,
        totalAmountPaid: verifiedRevenue,
      },
      charts: {
        bookingStatuses: Object.entries(counts).map(([status, count]) => ({ status, count })),
        bookingTrends,
        revenueTrends,
      },
      recentBookings: bookings.recent,
      recentPayments: paymentSummary.recent,
      upcomingBookings: bookings.upcoming,
      awaitingPayments: bookings.awaitingPayment,
    };
  }

  if (user.role === "MANAGER") {
    const packages = await CateringPackage.aggregate<{ total: number; active: number }>([
      { $match: { managerId: userId, isDeleted: { $ne: true } } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$isAvailable", true] }, { $eq: ["$isVisible", true] }] },
                1,
                0,
              ],
            },
          },
        },
      },
      { $project: { _id: 0, total: 1, active: 1 } },
    ]);
    const counts = countByStatus(bookings.statuses, bookingStatuses);
    const progress = countByStatus(bookings.progress, progressStatuses);
    const paid = single(bookings.paidCounts);
    const packageTotal = single(packages)?.total ?? 0;
    const totalBookings = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const waitingPayment = paid?.unpaidCompleted ?? 0;
    return {
      role: user.role,
      stats: {
        totalCateringPackages: packageTotal,
        assignedPackages: packageTotal,
        activePackages: single(packages)?.active ?? 0,
        totalBookingRequests: totalBookings,
        totalBookings,
        pendingBookings: counts.PENDING,
        confirmedBookings: counts.CONFIRMED,
        preparationBookings: progress.PREPARATION,
        inProgressBookings: progress.IN_PROGRESS,
        completedEvents: counts.COMPLETED,
        completedBookings: counts.COMPLETED,
        rejectedOrCancelledBookings: counts.REJECTED + counts.CANCELLED,
        paidBookings: paid?.paid ?? 0,
        completedEventsAwaitingPayment: waitingPayment,
        completedAwaitingPayment: waitingPayment,
        awaitingPaymentBookings: waitingPayment,
        totalRevenue: verifiedRevenue,
        totalRevenueReceived: verifiedRevenue,
        verifiedRevenue,
        successfulTransactions,
        pendingPaymentAmount: pendingPayments,
      },
      charts: {
        bookingStatuses: Object.entries(counts).map(([status, count]) => ({ status, count })),
        bookingTrends,
        revenueTrends,
        monthlyRevenue,
        popularPackages: bookings.popularity,
      },
      recentBookings: bookings.recent,
      recentPayments: paymentSummary.recent,
      awaitingPayments: bookings.awaitingPayment,
    };
  }

  const authDb = getAuthDatabase();
  const [userFacets] = await authDb
    .collection("user")
    .aggregate<UserFacet>(buildUserOverviewPipeline(range))
    .toArray();
  const [packageCounts] = await CateringPackage.aggregate<{ total: number }>([
    { $match: { isDeleted: { $ne: true } } },
    { $count: "total" },
  ]);
  const managerGroups = bookings.byManager ?? [];
  const managerRecords =
    managerGroups.length > 0
      ? await authDb
          .collection("user")
          .find({
            _id: { $in: managerGroups.map((group) => new mongoose.Types.ObjectId(group._id)) },
          })
          .project<{ _id: mongoose.Types.ObjectId; name?: string; email?: string }>({
            name: 1,
            email: 1,
          })
          .toArray()
      : [];
  const managerById = new Map(
    managerRecords.map((manager) => [
      manager._id.toString(),
      { name: manager.name ?? "", email: manager.email ?? "" },
    ]),
  );
  const bookingsByManager = managerGroups.map((group) => {
    const managerId = group._id.toString();
    const manager = managerById.get(managerId);
    return {
      managerId,
      name: manager?.name || "Unnamed manager",
      email: manager?.email ?? "",
      bookings: group.bookings,
      confirmed: group.confirmed,
      completed: group.completed,
    };
  });
  const counts = countByStatus(bookings.statuses, bookingStatuses);
  const roles = countByStatus(userFacets?.roles ?? [], ["CUSTOMER", "MANAGER", "ADMIN"]);
  const totalBookings = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const packageTotal = packageCounts?.total ?? 0;
  const waitingPayment = single(bookings.paidCounts)?.unpaidCompleted ?? 0;
  const growthByDate = new Map<string, { customers: number; managers: number }>();
  for (const row of userFacets?.growth ?? []) {
    const current = growthByDate.get(row._id.date) ?? { customers: 0, managers: 0 };
    if (row._id.role === "CUSTOMER") current.customers = row.count;
    if (row._id.role === "MANAGER") current.managers = row.count;
    growthByDate.set(row._id.date, current);
  }

  return {
    role: user.role,
    stats: {
      totalRegisteredCustomers: roles.CUSTOMER,
      totalCateringManagers: roles.MANAGER,
      totalCateringPackages: packageTotal,
      totalCustomers: roles.CUSTOMER,
      totalManagers: roles.MANAGER,
      totalPackages: packageTotal,
      totalBookings,
      pendingBookings: counts.PENDING,
      confirmedBookings: counts.CONFIRMED,
      totalCompletedEvents: counts.COMPLETED,
      completedEvents: counts.COMPLETED,
      completedBookings: counts.COMPLETED,
      cancelledOrRejectedBookings: counts.CANCELLED + counts.REJECTED,
      totalRevenueReceived: verifiedRevenue,
      verifiedRevenue,
      successfulTransactions,
      pendingPaymentAmount: pendingPayments,
      completedEventsAwaitingPayment: waitingPayment,
      completedAwaitingPayment: waitingPayment,
      awaitingPaymentBookings: waitingPayment,
      paidBookings: single(bookings.paidCounts)?.paid ?? 0,
    },
    charts: {
      bookingStatuses: Object.entries(counts).map(([status, count]) => ({ status, count })),
      bookingTrends,
      revenueTrends,
      monthlyRevenue,
      popularPackages: bookings.popularity,
      bookingsByManager,
      userGrowth: completeTrend(
        [...growthByDate].map(([date, countsForDate]) => ({
          _id: date,
          count: countsForDate.customers + countsForDate.managers,
        })),
        range,
        "count",
      ),
      customerGrowth: completeTrend(
        [...growthByDate].map(([date, countsForDate]) => ({
          _id: date,
          count: countsForDate.customers,
        })),
        range,
        "count",
      ),
      managerGrowth: completeTrend(
        [...growthByDate].map(([date, countsForDate]) => ({
          _id: date,
          count: countsForDate.managers,
        })),
        range,
        "count",
      ),
    },
    recentBookings: bookings.recent,
    recentPayments: paymentSummary.recent,
    awaitingPayments: bookings.awaitingPayment,
    recentUsers: userFacets?.recent ?? [],
  };
}
