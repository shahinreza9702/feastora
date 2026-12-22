"use client";

import { useEffect, useState } from "react";

interface PublicReview {
  rating: number;
  comment: string;
  createdAt: string;
}

export function ReviewTestimonials() {
  const [reviews, setReviews] = useState<PublicReview[] | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const apiURL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";
    fetch(`${apiURL.replace(/\/$/, "")}/reviews`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = (await response.json()) as {
          success?: boolean;
          data?: PublicReview[];
          message?: string;
        };
        if (!response.ok || result.success !== true || !result.data) {
          throw new Error(result.message ?? "Customer reviews could not be loaded.");
        }
        setReviews(result.data);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setErrorMessage(
          error instanceof Error ? error.message : "Customer reviews could not be loaded.",
        );
      });
    return () => controller.abort();
  }, []);

  return (
    <section className="reviews-section" aria-labelledby="reviews-title">
      <div className="section">
        <div className="section-heading section-heading--center">
          <span className="eyebrow">From the table</span>
          <h2 id="reviews-title">Kind words from <em>our customers.</em></h2>
        </div>
        {errorMessage ? (
          <p className="notice notice--error" role="status">{errorMessage}</p>
        ) : null}
        {!reviews && !errorMessage ? (
          <p className="notice" role="status">Loading customer reviews…</p>
        ) : null}
        {reviews?.length === 0 ? (
          <p className="notice" role="status">
            No customer reviews have been published yet. Reviews from completed,
            paid bookings will appear here first.
          </p>
        ) : null}
        {reviews && reviews.length > 0 ? (
          <div className="reviews-grid">
            {reviews.map((review) => (
              <article
                className="review-card"
                key={`${review.createdAt}-${review.comment}`}
              >
                <p className="review-card__rating" aria-label={`${review.rating} out of 5 stars`}>
                  {"★".repeat(review.rating)}
                </p>
                <blockquote>{review.comment}</blockquote>
                <time dateTime={review.createdAt}>
                  {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
                    new Date(review.createdAt),
                  )}
                </time>
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
