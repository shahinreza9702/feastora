"use client";

import { authenticatedApiFetch } from "./authenticated-api";

export type BookingStatus =
  | "PENDING"
  | "CONFIRMED"
  | "REJECTED"
  | "CANCELLED"
  | "COMPLETED";
export type EventProgressStatus =
  | "NOT_STARTED"
  | "PREPARATION"
  | "IN_PROGRESS"
  | "COMPLETED";
export type BookingEventType =
  | "WEDDING"
  | "BIRTHDAY"
  | "CORPORATE"
  | "PRIVATE_PARTY"
  | "OTHER";

export interface Booking {
  _id: string;
  bookingReference: string;
  customerId: string;
  managerId: string;
  manager?: { name: string; email: string } | null;
  packageId: string;
  packageSnapshot: {
    name: string;
    slug: string;
    image: string;
    categoryName: string;
  };
  customerContact: { name: string; email: string; phone: string };
  event: {
    title: string;
    type: BookingEventType;
    startsAt: string;
    endsAt: string;
    location: string;
    guestCount: number;
    requirements: string;
  };
  pricePerPerson: number;
  totalAmount: number;
  currency: "BDT";
  status: BookingStatus;
  progressStatus: EventProgressStatus;
  managerResponse?: {
    response?: "CONFIRMED" | "REJECTED";
    respondedAt?: string;
    note?: string;
  };
  cancellation?: { cancelledAt?: string; reason?: string };
  payment: { status: "UNPAID" | "PENDING" | "PAID" | "FAILED" | "REFUNDED" };
  issueStatus?: "OPEN" | "RESOLVED";
  issueNote?: string;
  issueReportedAt?: string;
  issueResolvedAt?: string;
  statusHistory: Array<{
    kind: "BOOKING_STATUS" | "EVENT_PROGRESS";
    previousValue: string | null;
    newValue: string;
    actorRole: "CUSTOMER" | "MANAGER" | "ADMIN";
    note: string;
    occurredAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface BookingList {
  items: Booking[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export async function authenticatedApiJson<T>(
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

export function formatBookingDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export const bookingStatusLabels: Record<BookingStatus, string> = {
  PENDING: "Awaiting manager",
  CONFIRMED: "Confirmed",
  REJECTED: "Declined",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
};

export const progressStatusLabels: Record<EventProgressStatus, string> = {
  NOT_STARTED: "Not started",
  PREPARATION: "Preparation",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

export const eventTypeLabels: Record<BookingEventType, string> = {
  WEDDING: "Wedding",
  BIRTHDAY: "Birthday",
  CORPORATE: "Corporate",
  PRIVATE_PARTY: "Private party",
  OTHER: "Other",
};
