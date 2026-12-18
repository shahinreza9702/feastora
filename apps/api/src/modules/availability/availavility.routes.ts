import express, { type Request, type Response } from "express";
import app from "../../app.ts";

export const availabilityRouter = express.Router();

availabilityRouter.get("/", (req, res) => {
  res.send("Server is available and coming from CaterPro API!");
});

// mount the router on an app
