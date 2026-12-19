import express from "express";

export const availabilityRouter = express.Router();

availabilityRouter.get("/", (_req, res) => {
  res.json({ success: true, data: { status: "ok" } });
});
