import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { RequestHandler } from "express";
import {
  aiChatRequestSchema,
  answerCustomerChat,
  AssistantUnavailableError,
} from "./ai-assistant.service.ts";
import { findRelevantPackages } from "./catalog.repository.ts";
import { generateAssistantPlan } from "./gemini.service.ts";
import { authenticate, requireRole } from "../../auth/auth.middleware.ts";

export function createAiChatRateLimit(limit = 10): RequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: "Too many assistant requests. Please try again in a minute.",
      });
    },
  });
}

const validateChatRequest: RequestHandler = (req, res, next) => {
  const parsed = aiChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid assistant conversation",
      errors: parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
    return;
  }
  req.body = parsed.data;
  next();
};

export const aiRouter = Router();

aiRouter.post(
  "/chat",
  createAiChatRateLimit(),
  validateChatRequest,
  authenticate,
  requireRole("CUSTOMER"),
  async (req, res, next) => {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({
        success: false,
        message:
          "The AI assistant is not configured yet. Please try again later.",
      });
      return;
    }

    try {
      const { messages } = aiChatRequestSchema.parse(req.body);
      const result = await answerCustomerChat(messages, {
        findPackages: findRelevantPackages,
        generatePlan: generateAssistantPlan,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      if (error instanceof AssistantUnavailableError) {
        res.status(503).json({
          success: false,
          message: error.message,
        });
        return;
      }
      next(error);
    }
  },
);
