import { Router } from "express";
import { z } from "zod";
import { ContactMessage } from "../../models/contact-message.model.ts";

export const contactRouter = Router();

export const contactSubmissionSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
    email: z.string().trim().email("Enter a valid email address").max(254),
    phone: z
      .string()
      .trim()
      .max(25)
      .regex(/^[+0-9().\-\s]*$/, "Enter a valid phone number")
      .optional()
      .default(""),
    subject: z
      .enum(["GENERAL", "BOOKING", "PACKAGE", "PARTNER", "SUPPORT"])
      .optional()
      .default("GENERAL"),
    message: z
      .string()
      .trim()
      .min(10, "Message must be at least 10 characters")
      .max(2000),
  })
  .strict();

contactRouter.post("/", async (req, res, next) => {
  const parsed = contactSubmissionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Please check the contact form details",
      errors: parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
    return;
  }

  try {
    const created = await ContactMessage.create({
      name: parsed.data.name,
      email: parsed.data.email.toLowerCase(),
      phone: parsed.data.phone,
      subject: parsed.data.subject,
      message: parsed.data.message,
    });
    res.status(201).json({
      success: true,
      message: "Thanks for reaching out. Your message has been received.",
      data: { id: created._id.toString() },
    });
  } catch (error) {
    next(error);
  }
});
