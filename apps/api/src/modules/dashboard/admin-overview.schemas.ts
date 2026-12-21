import { z } from "zod";

export const adminOverviewQuerySchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    year: z.coerce.number().int().min(1970).max(9999).optional(),
  })
  .strict()
  .superRefine(({ from, to, month, year }, context) => {
    if (Boolean(from) !== Boolean(to)) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "Both start and end dates are required",
      });
    }
    if (from && to && from > to) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "End date must be on or after start date",
      });
    }
    if (Boolean(month) !== Boolean(year)) {
      context.addIssue({
        code: "custom",
        path: ["year"],
        message: "Month and year must be supplied together",
      });
    }
  });

