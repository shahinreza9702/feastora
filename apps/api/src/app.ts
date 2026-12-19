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
import { availabilityRouter } from "./modules/availability/availavility.routes.ts";
import { categoriesRouter } from "./modules/categories/categories.routes.ts";
import { packagesRouter } from "./modules/packages/packages.routes.ts";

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
app.use(express.json({ limit: "1mb" }));
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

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
app.use("/api/categories", categoriesRouter);
app.use("/api/packages", packagesRouter);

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
