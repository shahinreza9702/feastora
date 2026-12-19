import { toNodeHandler } from "better-auth/node";
import type { RequestHandler } from "express";
import { AuthConfigurationError, getAuth } from "./auth.ts";

export const betterAuthHandler: RequestHandler = async (req, res, next) => {
  try {
    const auth = await getAuth();
    await toNodeHandler(auth)(req, res);
  } catch (error) {
    if (error instanceof AuthConfigurationError) {
      res.status(503).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
};
