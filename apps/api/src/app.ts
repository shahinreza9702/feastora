import express, { type Express, type Request, type Response } from "express";
import { availabilityRouter } from "./modules/availability/availavility.routes.ts";

const app: Express = express();

app.use("/availability", availabilityRouter);

app.get("/", (req: Request, res: Response) => {
  res.send("Hello Cater Buddy!");
});

// app.listen(5000);
export default app;
