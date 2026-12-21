import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import mongoose from "mongoose";
import { isGoogleOAuthConfigured } from "./auth/auth.ts";
import { betterAuthHandler } from "./auth/auth-handler.ts";
import { availabilityRouter } from "./modules/availability/availavility.routes.ts";
import { aiRouter } from "./modules/ai/ai.routes.ts";
import { adminAuthRouter } from "./modules/admin/auth.routes.ts";
import { authProfileRouter } from "./modules/auth/auth.routes.ts";
import { categoriesRouter } from "./modules/categories/categories.routes.ts";
import { adminCategoriesRouter } from "./modules/categories/management.routes.ts";
import { adminOverviewRouter } from "./modules/dashboard/admin-overview.routes.ts";
import { analyticsRouter } from "./modules/dashboard/analytics.routes.ts";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.ts";
import {
  adminBookingsRouter,
  bookingsRouter,
  managerBookingsRouter,
} from "./modules/bookings/bookings.routes.ts";
import { paymentsRouter } from "./modules/payments/payments.routes.ts";
import { reviewsRouter } from "./modules/reviews/reviews.routes.ts";
import { notificationsRouter } from "./modules/notifications/notifications.routes.ts";
import { mediaRouter } from "./modules/media/media.routes.ts";
import {
  adminPackagesRouter,
  managerPackagesRouter,
} from "./modules/packages/management.routes.ts";
import { packagesRouter } from "./modules/packages/packages.routes.ts";
import { contactRouter } from "./modules/contact/contact.routes.ts";

const app: Express = express();
const allowedOrigins = (process.env.WEB_ORIGIN ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.includes(origin));
    },
    credentials: true,
  }),
);
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

app.get("/api/auth/config", (_req, res) => {
  res.json({ success: true, data: { googleEnabled: isGoogleOAuthConfigured() } });
});
app.all("/api/auth", betterAuthHandler);
app.all("/api/auth/*splat", betterAuthHandler);

app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req: Request, res: Response) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    success: connected,
    data: {
      status: connected ? "ok" : "unavailable",
      database: connected ? "connected" : "disconnected",
    },
  });
});

app.use("/availability", availabilityRouter);
app.use("/api/availability", availabilityRouter);
app.use("/api/ai", aiRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/admin", adminOverviewRouter);
app.use("/api/media", mediaRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/admin/categories", adminCategoriesRouter);
app.use("/api/packages", packagesRouter);
app.use("/api/admin/packages", adminPackagesRouter);
app.use("/api/manager/packages", managerPackagesRouter);
app.use("/api/bookings", bookingsRouter);
app.use("/api/manager/bookings", managerBookingsRouter);
app.use("/api/admin/bookings", adminBookingsRouter);
app.use(
  "/api/payments",
  express.urlencoded({ extended: false, limit: "32kb", parameterLimit: 50 }),
  paymentsRouter,
);
app.use("/api/reviews", reviewsRouter);
app.use("/api/contact", contactRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api", authProfileRouter);
app.use("/api/admin", adminAuthRouter);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error("API request failed", {
    name: error instanceof Error ? error.name : "UnknownError",
  });
  res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

app.use(errorHandler);

export default app;
