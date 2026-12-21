"use client";

import { useState, type FormEvent } from "react";
import { z } from "zod";
import { useToast } from "@/components/toast-provider";

const newsletterEmailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address");

export function NewsletterForm() {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = newsletterEmailSchema.safeParse(email);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Enter a valid email address";
      setError(message);
      toast.error(message);
      return;
    }
    setError("");
    setStatus(
      "Thanks! Newsletter delivery will be enabled once an email provider is configured.",
    );
    toast.info("Newsletter signup saved for this preview. Email delivery is not configured yet.");
    setEmail("");
  }

  return (
    <form className="newsletter" onSubmit={subscribe}>
      <label htmlFor="newsletter-email">CaterPro notes, menus, and planning ideas</label>
      <div className="newsletter__row">
        <input
          autoComplete="email"
          id="newsletter-email"
          maxLength={254}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          required
          type="email"
          value={email}
        />
        <button type="submit">Subscribe</button>
      </div>
      {error ? (
        <p className="newsletter__status" role="alert">
          {error}
        </p>
      ) : status ? (
        <p className="newsletter__status" role="status">
          {status}
        </p>
      ) : (
        <p className="newsletter__hint">
          UI-only preview. No newsletter email is sent until email delivery is configured.
        </p>
      )}
    </form>
  );
}
