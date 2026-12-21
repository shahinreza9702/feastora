import { type PipelineStage } from "mongoose";
import { getAuthDatabase } from "../../auth/auth.ts";
import { Booking } from "../../models/booking.model.ts";
import { CateringPackage } from "../../models/catering-package.model.ts";
import { Payment } from "../../models/payment.model.ts";
import {
  adminOverviewQuerySchema,
} from "./admin-overview.schemas.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AdminOverviewQuery {
  from?: Date;
  toExclusive?: Date;
  year: number;
  month: number;
}

interface SalesGroup {
  _id: string;
  sales: number;
  orders: number;
  paidOrders: number;
}

interface OverviewFacet {
  totals: Array<{
    sales: number;
    orders: number;
    paidOrders: number;
  }>;
  monthlyReport: SalesGroup[];
  dailyReport: SalesGroup[];
  monthlySales: SalesGroup[];
  dailySales: SalesGroup[];
  bestMonth: SalesGroup[];
  bestDay: SalesGroup[];
}

interface SalesPoint {
  date: string;
  sales: number;
  orders: number;
}

function utcDay(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function parseAdminOverviewQuery(
  input: unknown,
  now = new Date(),
): AdminOverviewQuery {
  const parsed = adminOverviewQuerySchema.parse(input);
  const from = parsed.from ? utcDay(parsed.from) : undefined;
  const toExclusive = parsed.to
    ? new Date(utcDay(parsed.to).getTime() + DAY_MS)
    : undefined;

  return {
    ...(from ? { from } : {}),
    ...(toExclusive ? { toExclusive } : {}),
    year: parsed.year ?? now.getUTCFullYear(),
    month: parsed.month ?? now.getUTCMonth() + 1,
  };
}

function rangeStages(
  query: AdminOverviewQuery,
): PipelineStage.FacetPipelineStage[] {
  if (!query.from || !query.toExclusive) return [];
  return [
    {
      $match: {
        deliveredAt: { $gte: query.from, $lt: query.toExclusive },
      },
    },
  ];
}

function windowStages(
  query: AdminOverviewQuery,
  windowStart: Date,
  windowEnd: Date,
): PipelineStage.FacetPipelineStage[] {
  const start = query.from && query.from > windowStart ? query.from : windowStart;
  const end =
    query.toExclusive && query.toExclusive < windowEnd
      ? query.toExclusive
      : windowEnd;
  if (start >= end) return [{ $match: { _id: { $exists: false } } }];
  return [{ $match: { deliveredAt: { $gte: start, $lt: end } } }];
}

function groupByDate(format: string): PipelineStage.FacetPipelineStage {
  return {
    $group: {
      _id: {
        $dateToString: {
          format,
          date: "$deliveredAt",
          timezone: "UTC",
        },
      },
      sales: { $sum: "$salesAmount" },
      orders: { $sum: 1 },
      paidOrders: {
        $sum: {
          $cond: [{ $gt: [{ $size: "$verifiedPayment" }, 0] }, 1, 0],
        },
      },
    },
  };
}

export function buildAdminOverviewPipeline(
  query: AdminOverviewQuery,
): PipelineStage[] {
  const yearStart = new Date(Date.UTC(query.year, 0, 1));
  const yearEnd = new Date(Date.UTC(query.year + 1, 0, 1));
  const monthStart = new Date(Date.UTC(query.year, query.month - 1, 1));
  const monthEnd = new Date(Date.UTC(query.year, query.month, 1));
  const completedAt = {
    $max: {
      $map: {
        input: {
          $filter: {
            input: "$statusHistory",
            as: "entry",
            cond: {
              $and: [
                { $eq: ["$$entry.kind", "BOOKING_STATUS"] },
                { $eq: ["$$entry.newValue", "COMPLETED"] },
              ],
            },
          },
        },
        as: "entry",
        in: "$$entry.occurredAt",
      },
    },
  };

  return [
    { $match: { status: "COMPLETED", progressStatus: "COMPLETED" } },
    { $set: { deliveredAt: completedAt } },
    { $match: { deliveredAt: { $type: "date" } } },
    {
      $lookup: {
        from: Payment.collection.name,
        let: { bookingId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$bookingId", "$$bookingId"] },
              paymentStatus: "SUCCESS",
              currency: "BDT",
              validatedAt: { $type: "date" },
            },
          },
          { $project: { _id: 0, amount: 1 } },
          { $limit: 1 },
        ],
        as: "verifiedPayment",
      },
    },
    {
      $set: {
        salesAmount: {
          $ifNull: [{ $arrayElemAt: ["$verifiedPayment.amount", 0] }, 0],
        },
      },
    },
    {
      $facet: {
        totals: [
          ...rangeStages(query),
          {
            $group: {
              _id: null,
              sales: { $sum: "$salesAmount" },
              orders: { $sum: 1 },
              paidOrders: {
                $sum: {
                  $cond: [{ $gt: [{ $size: "$verifiedPayment" }, 0] }, 1, 0],
                },
              },
            },
          },
          { $project: { _id: 0, sales: 1, orders: 1, paidOrders: 1 } },
        ],
        monthlyReport: [
          ...rangeStages(query),
          groupByDate("%Y-%m"),
          { $sort: { _id: 1 } },
        ],
        dailyReport: [
          ...windowStages(query, monthStart, monthEnd),
          groupByDate("%Y-%m-%d"),
          { $sort: { _id: 1 } },
        ],
        monthlySales: [
          ...windowStages(query, yearStart, yearEnd),
          groupByDate("%m"),
          { $sort: { _id: 1 } },
        ],
        dailySales: [
          ...windowStages(query, monthStart, monthEnd),
          groupByDate("%d"),
          { $sort: { _id: 1 } },
        ],
        bestMonth: [
          ...rangeStages(query),
          groupByDate("%Y-%m"),
          { $match: { sales: { $gt: 0 } } },
          { $sort: { sales: -1, _id: 1 } },
          { $limit: 1 },
        ],
        bestDay: [
          ...rangeStages(query),
          groupByDate("%Y-%m-%d"),
          { $match: { sales: { $gt: 0 } } },
          { $sort: { sales: -1, _id: 1 } },
          { $limit: 1 },
        ],
      },
    },
  ];
}

function single<T>(rows: T[]): T | undefined {
  return rows[0];
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function completeMonthlySales(
  rows: SalesGroup[],
  year: number,
): SalesPoint[] {
  const values = new Map(rows.map((row) => [Number(row._id), row]));
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const row = values.get(month);
    return {
      date: `${year}-${String(month).padStart(2, "0")}`,
      sales: roundMoney(row?.sales ?? 0),
      orders: row?.orders ?? 0,
    };
  });
}

function completeDailySales(
  rows: SalesGroup[],
  year: number,
  month: number,
): SalesPoint[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const values = new Map(rows.map((row) => [Number(row._id), row]));
  return Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const row = values.get(day);
    return {
      date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      sales: roundMoney(row?.sales ?? 0),
      orders: row?.orders ?? 0,
    };
  });
}

function salesReport(rows: SalesGroup[]): SalesPoint[] {
  return rows.map((row) => ({
    date: row._id,
    sales: roundMoney(row.sales),
    orders: row.orders,
  }));
}

function bestResult(
  rows: SalesGroup[],
): { date: string; sales: number; orders: number } | null {
  const row = single(rows);
  return row
    ? { date: row._id, sales: roundMoney(row.sales), orders: row.orders }
    : null;
}

export async function getAdminOverview(
  query: AdminOverviewQuery,
): Promise<Record<string, unknown>> {
  const bookingDateFilter =
    query.from && query.toExclusive
      ? { createdAt: { $gte: query.from, $lt: query.toExclusive } }
      : {};
  const [totalPackages, totalCustomers, totalManagers, totalBookings, completedEvents, awaitingPaymentBookings, newOrders, facets] = await Promise.all([
    CateringPackage.countDocuments({
      isDeleted: { $ne: true },
      isVisible: true,
      isAvailable: true,
    }),
    getAuthDatabase()
      .collection("user")
      .countDocuments({ role: "CUSTOMER" }),
    getAuthDatabase()
      .collection("user")
      .countDocuments({ role: "MANAGER" }),
    Booking.countDocuments(),
    Booking.countDocuments({
      status: "COMPLETED",
      progressStatus: "COMPLETED",
    }),
    Booking.countDocuments({
      status: "COMPLETED",
      progressStatus: "COMPLETED",
      "payment.status": "UNPAID",
    }),
    Booking.countDocuments(bookingDateFilter),
    Booking.aggregate<OverviewFacet>(buildAdminOverviewPipeline(query)),
  ]);
  const salesData = single(facets ?? []) ?? {
    totals: [],
    monthlyReport: [],
    dailyReport: [],
    monthlySales: [],
    dailySales: [],
    bestMonth: [],
    bestDay: [],
  };
  const totals = single(salesData.totals);
  const totalDeliveredSales = roundMoney(totals?.sales ?? 0);
  const paidDeliveredOrderCount = totals?.paidOrders ?? 0;

  return {
    period: {
      from: query.from?.toISOString().slice(0, 10) ?? null,
      to: query.toExclusive
        ? new Date(query.toExclusive.getTime() - DAY_MS)
            .toISOString()
            .slice(0, 10)
        : null,
      year: query.year,
      month: query.month,
    },
    stats: {
      totalProducts: totalPackages,
      totalCustomers,
      totalManagers,
      totalBookings,
      completedEvents,
      awaitingPaymentBookings,
      newOrders,
      deliverySales: totalDeliveredSales,
      totalDeliveredSales,
      totalDeliveredOrders: totals?.orders ?? 0,
      paidDeliveredOrderCount,
      averageOrderValue:
        paidDeliveredOrderCount > 0
          ? roundMoney(totalDeliveredSales / paidDeliveredOrderCount)
          : 0,
      bestMonth: bestResult(salesData.bestMonth),
      bestDay: bestResult(salesData.bestDay),
    },
    monthlySales: completeMonthlySales(salesData.monthlySales, query.year),
    dailySales: completeDailySales(
      salesData.dailySales,
      query.year,
      query.month,
    ),
    monthlyReport: salesReport(salesData.monthlyReport),
    dailyReport: salesReport(salesData.dailyReport),
  };
}

