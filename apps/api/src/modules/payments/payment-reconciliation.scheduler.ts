import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  loadReconciliationConfig,
  PaymentReconciliationService,
  type ReconciliationConfig,
  type ReconciliationRunSummary,
} from "./payment-reconciliation.ts";
import {
  loadSSLCommerzSettings,
  SSLCommerzClient,
  type SSLCommerzSettings,
} from "./sslcommerz.service.ts";

const COORDINATION_LOCK_COLLECTION = "caterpro_coordination_locks";
const PAYMENT_RECONCILIATION_LOCK_ID = "payment-reconciliation";

type MongooseDatabase = NonNullable<typeof mongoose.connection.db>;

export interface ReconciliationLock {
  acquire(owner: string, leaseMs: number): Promise<boolean>;
  release(owner: string): Promise<void>;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export class MongoReconciliationLock implements ReconciliationLock {
  private readonly getDatabase: () => MongooseDatabase | undefined;

  constructor(getDatabase: () => MongooseDatabase | undefined) {
    this.getDatabase = getDatabase;
  }

  async acquire(owner: string, leaseMs: number): Promise<boolean> {
    const database = this.getDatabase();
    if (!database) return false;
    const locks = database.collection<{
      _id: string;
      owner?: string;
      expiresAt?: Date;
    }>(COORDINATION_LOCK_COLLECTION);
    const now = new Date();
    try {
      const result = await locks.updateOne(
        {
          _id: PAYMENT_RECONCILIATION_LOCK_ID,
          $or: [
            { owner: { $exists: false } },
            { expiresAt: { $lte: now } },
          ],
        },
        {
          $set: {
            owner,
            expiresAt: new Date(now.getTime() + leaseMs),
          },
        },
        { upsert: true },
      );
      return result.modifiedCount === 1 || result.upsertedCount === 1;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw error;
    }
  }

  async release(owner: string): Promise<void> {
    const database = this.getDatabase();
    if (!database) return;
    const locks = database.collection<{
      _id: string;
      owner?: string;
      expiresAt?: Date;
    }>(COORDINATION_LOCK_COLLECTION);
    await locks.updateOne(
      { _id: PAYMENT_RECONCILIATION_LOCK_ID, owner },
      { $unset: { owner: "", expiresAt: "" } },
    );
  }
}

export type ReconciliationSchedulerRunResult =
  | ReconciliationRunSummary
  | "DISABLED"
  | "ALREADY_RUNNING"
  | "SKIPPED_LOCKED"
  | "FAILED";

export interface PaymentReconciliationSchedulerOptions {
  service: PaymentReconciliationService;
  config: ReconciliationConfig;
  lock: ReconciliationLock;
  lockLeaseMs?: number;
  logger?: (message: string, details?: Record<string, unknown>) => void;
}

export class PaymentReconciliationScheduler {
  private readonly service: PaymentReconciliationService;
  private readonly config: ReconciliationConfig;
  private readonly lock: ReconciliationLock;
  private readonly lockLeaseMs: number;
  private readonly logger: (
    message: string,
    details?: Record<string, unknown>,
  ) => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private stopRequested = false;
  private fullRunPromise: Promise<ReconciliationSchedulerRunResult> | undefined;

  constructor(options: PaymentReconciliationSchedulerOptions) {
    this.service = options.service;
    this.config = options.config;
    this.lock = options.lock;
    this.lockLeaseMs =
      options.lockLeaseMs ??
      Math.max(60_000, options.config.batchSize * 40_000);
    this.logger =
      options.logger ??
      ((message, details = {}) => {
        console.log(`[payment-reconciliation] ${message}`, JSON.stringify(details));
      });
  }

  start(): void {
    if (!this.config.enabled || this.started) return;
    this.started = true;
    this.scheduleNext(0);
  }

  async stop(): Promise<void> {
    this.started = false;
    this.stopRequested = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const activeRun = this.fullRunPromise;
    if (activeRun) {
      try {
        await activeRun;
      } catch {
        // The run records its own safe failure; shutdown should continue.
      }
    }
  }

  runOnce(): Promise<ReconciliationSchedulerRunResult> {
    if (this.fullRunPromise) {
      return Promise.resolve("ALREADY_RUNNING");
    }
    this.stopRequested = false;
    const execution = this.executeRun();
    const tracked = execution.finally(() => {
      if (this.fullRunPromise === tracked) {
        this.fullRunPromise = undefined;
      }
    });
    this.fullRunPromise = tracked;
    return execution;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.started) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.runOnce().finally(() => {
        if (this.started) {
          this.scheduleNext(this.config.intervalMs);
        }
      });
    }, delayMs);
    if (typeof this.timer.unref === "function") {
      this.timer.unref();
    }
  }

  private async executeRun(): Promise<ReconciliationSchedulerRunResult> {
    if (!this.config.enabled) return "DISABLED";
    const owner = randomUUID();
    let acquired = false;
    try {
      acquired = await this.lock.acquire(owner, this.lockLeaseMs);
    } catch (error) {
      this.logger("Payment reconciliation lock acquisition failed", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      return "FAILED";
    }
    if (!acquired) {
      return "SKIPPED_LOCKED";
    }
    try {
      const summary = await this.service.runBatch({
        shouldStop: () => this.stopRequested,
      });
      this.logger("Payment reconciliation run completed", {
        scanned: summary.scanned,
        processed: summary.processed,
        settled: summary.settled,
        unresolved: summary.unresolved,
        skipped: summary.skipped,
      });
      return summary;
    } catch (error) {
      this.logger("Payment reconciliation run failed", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      return "FAILED";
    } finally {
      try {
        await this.lock.release(owner);
      } catch (error) {
        this.logger("Payment reconciliation lock release failed", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }
  }
}

export function createPaymentReconciliationScheduler(
  environment: NodeJS.ProcessEnv = process.env,
): PaymentReconciliationScheduler | undefined {
  let config: ReconciliationConfig;
  try {
    config = loadReconciliationConfig(environment);
  } catch (error) {
    console.warn(
      "Payment reconciliation scheduler is disabled because its configuration is invalid",
      { name: error instanceof Error ? error.name : "UnknownError" },
    );
    return undefined;
  }
  if (!config.enabled) {
    console.log("Payment reconciliation scheduler is disabled by configuration");
    return undefined;
  }

  let settings: SSLCommerzSettings | undefined;
  try {
    settings = loadSSLCommerzSettings(environment);
  } catch {
    console.warn(
      "Payment reconciliation scheduler is disabled because SSLCommerz configuration is invalid",
    );
    return undefined;
  }
  if (!settings) {
    console.log(
      "Payment reconciliation scheduler is disabled because SSLCommerz is not configured",
    );
    return undefined;
  }

  const client = new SSLCommerzClient(settings);
  const service = new PaymentReconciliationService({ settings, config, client });
  const lock = new MongoReconciliationLock(() => {
    if (mongoose.connection.readyState !== 1) return undefined;
    return mongoose.connection.db;
  });
  return new PaymentReconciliationScheduler({
    service,
    config,
    lock,
    lockLeaseMs: Math.max(60_000, config.batchSize * 40_000),
  });
}
