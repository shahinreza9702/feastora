"use client";

import { useState, type FormEvent } from "react";
import { LoaderCircle, Send } from "lucide-react";
import { z } from "zod";
import { useToast } from "@/components/toast-provider";

const subjectOptions = [
  { value: "GENERAL", label: "General question" },
  { value: "BOOKING", label: "Booking or account support" },
  { value: "PACKAGE", label: "Package or menu question" },
  { value: "PARTNER", label: "Become a catering partner" },
  { value: "SUPPORT", label: "Other support request" },
] as const;

type ContactSubject = (typeof subjectOptions)[number]["value"];

const subjectValues = subjectOptions.map((option) => option.value) as [
  ContactSubject,
  ...ContactSubject[],
];

const contactSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().email("Enter a valid email address").max(254),
  phone: z
    .string()
    .trim()
    .max(25)
    .regex(/^[+0-9().\-\s]*$/, "Enter a valid phone number"),
  subject: z.enum(subjectValues),
  message: z
    .string()
    .trim()
    .min(10, "Message must be at least 10 characters")
    .max(2000),
});

function normalizeSubject(value?: string): ContactSubject {
  const upper = value?.trim().toUpperCase();
  return subjectValues.includes(upper as ContactSubject)
    ? (upper as ContactSubject)
    : "GENERAL";
}

export function ContactForm({ initialSubject }: { initialSubject?: string }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState<ContactSubject>(
    normalizeSubject(initialSubject),
  );
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    const parsed = contactSchema.safeParse({
      name,
      email,
      phone: phone.trim(),
      subject,
      message,
    });
    if (!parsed.success) {
      const messageText =
        parsed.error.issues[0]?.message ?? "Please check the contact form details.";
      setErrorMessage(messageText);
      toast.error(messageText);
      return;
    }

    setIsSubmitting(true);
    try {
      const apiUrl = (
        process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api"
      ).replace(/\/$/, "");
      const response = await fetch(`${apiUrl}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
        errors?: Array<{ message?: string }>;
      };
      if (!response.ok || result.success !== true) {
        throw new Error(
          result.message ??
            result.errors?.[0]?.message ??
            "Your message could not be sent.",
        );
      }
      const confirmation =
        result.message ??
        "Thanks for reaching out. Your message has been received.";
      setSuccessMessage(confirmation);
      toast.success(confirmation);
      setName("");
      setEmail("");
      setPhone("");
      setSubject("GENERAL");
      setMessage("");
    } catch (error) {
      const failure =
        error instanceof Error ? error.message : "Your message could not be sent.";
      setErrorMessage(failure);
      toast.error(failure);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="contact-form-card">
      <span className="eyebrow">Send a message</span>
      <h2>How can we help?</h2>
      <p>
        Tell us about your event, a package question, or a partnership idea.
        Messages are validated and saved by the CaterPro API.
      </p>
      <form className="contact-form" onSubmit={(event) => void submit(event)}>
        <div className="contact-form__row">
          <label htmlFor="contact-name">
            Full name
            <input
              autoComplete="name"
              id="contact-name"
              maxLength={100}
              minLength={2}
              onChange={(event) => setName(event.target.value)}
              required
              value={name}
            />
          </label>
          <label htmlFor="contact-email">
            Email address
            <input
              autoComplete="email"
              id="contact-email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
        </div>
        <div className="contact-form__row">
          <label htmlFor="contact-phone">
            Phone <small>optional</small>
            <input
              autoComplete="tel"
              id="contact-phone"
              maxLength={25}
              onChange={(event) => setPhone(event.target.value)}
              pattern="[+0-9().\-\\s]*"
              type="tel"
              value={phone}
            />
          </label>
          <label htmlFor="contact-subject">
            Topic
            <select
              id="contact-subject"
              onChange={(event) =>
                setSubject(event.target.value as ContactSubject)
              }
              value={subject}
            >
              {subjectOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label htmlFor="contact-message">
          Message
          <textarea
            id="contact-message"
            maxLength={2000}
            minLength={10}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Share your event date, guest count, or question."
            required
            value={message}
          />
        </label>
        {errorMessage ? (
          <p className="notice notice--error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {successMessage ? (
          <p className="contact-form__success" role="status">
            {successMessage}
          </p>
        ) : null}
        <div className="contact-form__footer">
          <small>We reply using the email address you provide.</small>
          <button className="button" disabled={isSubmitting} type="submit">
            {isSubmitting ? (
              <>
                <LoaderCircle
                  aria-hidden="true"
                  className="auth-spinner"
                  size={17}
                />
                Sending…
              </>
            ) : (
              <>
                Send message <Send aria-hidden="true" size={16} />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
