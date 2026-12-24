"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type TouchEvent,
} from "react";
import { motion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Quote,
  Star,
} from "lucide-react";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";

interface PublicReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  customerName: string;
  customerImage: string | null;
  packageName: string | null;
}

const AUTOPLAY_DELAY = 7500;

function formatReviewDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return `${first}${last}`.toUpperCase() || "FG";
}

function normalizePublicReviews(value: unknown): PublicReview[] {
  if (!Array.isArray(value)) {
    throw new Error("Customer reviews could not be loaded.");
  }
  const normalized: PublicReview[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const comment = typeof record.comment === "string" ? record.comment.trim() : "";
    const createdAt = typeof record.createdAt === "string" ? record.createdAt : "";
    const parsedDate = new Date(createdAt);
    const rating =
      typeof record.rating === "number" && Number.isFinite(record.rating)
        ? Math.min(5, Math.max(1, Math.round(record.rating)))
        : null;
    if (!comment || !rating || Number.isNaN(parsedDate.getTime())) continue;

    const customerName =
      typeof record.customerName === "string" && record.customerName.trim()
        ? record.customerName.trim()
        : "Feastora guest";
    const customerImage =
      typeof record.customerImage === "string" &&
      /^https?:\/\//i.test(record.customerImage.trim())
        ? record.customerImage.trim()
        : null;
    const packageName =
      typeof record.packageName === "string" && record.packageName.trim()
        ? record.packageName.trim()
        : null;
    const id =
      typeof record.id === "string" && record.id
        ? record.id
        : `${createdAt}-${normalized.length}`;

    normalized.push({
      id,
      rating,
      comment,
      createdAt,
      customerName,
      customerImage,
      packageName,
    });
  }
  return normalized;
}

function ReviewPortrait({
  imageFailed,
  onImageError,
  review,
}: {
  imageFailed: boolean;
  onImageError: () => void;
  review: PublicReview;
}) {
  if (review.customerImage && !imageFailed) {
    return (
      <div className="review-portrait review-portrait--photo">
        {/* Customer avatars come from arbitrary external hosts. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          alt=""
          decoding="async"
          loading="lazy"
          onError={onImageError}
          referrerPolicy="no-referrer"
          src={review.customerImage}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="review-portrait review-portrait--initials"
    >
      <span>{initialsFor(review.customerName)}</span>
    </div>
  );
}

export function ReviewTestimonials() {
  const [reviews, setReviews] = useState<PublicReview[] | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [requestKey, setRequestKey] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const touchStartX = useRef<number | null>(null);
  const reduceMotion = usePrefersReducedMotion();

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
          data?: unknown;
          message?: string;
        };
        if (!response.ok || result.success !== true || result.data === undefined) {
          throw new Error(result.message ?? "Customer reviews could not be loaded.");
        }
        return normalizePublicReviews(result.data);
      })
      .then((nextReviews) => {
        setReviews(nextReviews);
        setActiveIndex(0);
        setErrorMessage("");
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Customer reviews could not be loaded.",
        );
      });

    return () => controller.abort();
  }, [requestKey]);

  const count = reviews?.length ?? 0;
  const safeIndex = count > 0 ? Math.min(activeIndex, count - 1) : 0;
  const activeReview = reviews?.[safeIndex];
  const autoplayActive =
    count > 1 && !reduceMotion && !hovered && !focused && !userPaused;

  useEffect(() => {
    if (!autoplayActive) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((current) => (current + 1) % count);
    }, AUTOPLAY_DELAY);
    return () => window.clearTimeout(timer);
  }, [autoplayActive, count, safeIndex]);

  function goToPrevious() {
    if (count < 2) return;
    setActiveIndex((safeIndex - 1 + count) % count);
  }

  function goToNext() {
    if (count < 2) return;
    setActiveIndex((safeIndex + 1) % count);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToPrevious();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goToNext();
    }
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const startX = touchStartX.current;
    touchStartX.current = null;
    if (startX === null) return;
    const endX = event.changedTouches[0]?.clientX;
    if (endX === undefined) return;
    const delta = endX - startX;
    if (Math.abs(delta) < 44) return;
    if (delta < 0) {
      goToNext();
    } else {
      goToPrevious();
    }
  }

  function retry() {
    setReviews(null);
    setErrorMessage("");
    setFailedImages(new Set());
    setActiveIndex(0);
    setRequestKey((key) => key + 1);
  }

  return (
    <section className="reviews-section" aria-labelledby="reviews-title">
      <div className="reviews-editorial">
        <div className="reviews-heading">
          <div>
            <span className="eyebrow">From our table to yours</span>
            <h2 id="reviews-title">
              Kind Words From <em>Our Customers.</em>
            </h2>
          </div>
          <p className="reviews-heading__support">
            Every celebration has a story. Here are a few shared by our
            customers.
          </p>
        </div>

        {errorMessage ? (
          <div className="review-error" role="alert">
            <p>{errorMessage}</p>
            <button
              className="button button--quiet button--small"
              onClick={retry}
              type="button"
            >
              Try again
            </button>
          </div>
        ) : null}

        {!reviews && !errorMessage ? (
          <div
            aria-busy="true"
            className="review-loading"
            role="status"
          >
            <div aria-hidden="true" className="review-loading__portrait" />
            <div aria-hidden="true" className="review-loading__copy">
              <span className="review-loading__line review-loading__line--short" />
              <span className="review-loading__line" />
              <span className="review-loading__line" />
              <span className="review-loading__line review-loading__line--medium" />
              <span className="review-loading__line review-loading__line--short" />
            </div>
            <span className="sr-only">Loading customer reviews…</span>
          </div>
        ) : null}

        {reviews && reviews.length === 0 ? (
          <div className="review-empty" role="status">
            <Quote aria-hidden="true" size={36} strokeWidth={1.1} />
            <p>
              No customer reviews have been published yet. Reviews from
              completed, paid bookings will appear here first.
            </p>
          </div>
        ) : null}

        {reviews && reviews.length > 0 && activeReview ? (
          <div
            aria-label="Customer reviews"
            aria-roledescription="carousel"
            className="reviews-carousel"
            onBlurCapture={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget as Node | null)
              ) {
                setFocused(false);
              }
            }}
            onFocusCapture={() => setFocused(true)}
            onKeyDown={handleKeyDown}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onTouchEnd={handleTouchEnd}
            onTouchStart={handleTouchStart}
            role="region"
          >
            <div className="reviews-viewport">
              {reviews.map((review, index) => {
                const active = index === safeIndex;
                return (
                  <motion.article
                    aria-hidden={!active}
                    aria-label={`Review ${index + 1} of ${count}`}
                    aria-roledescription="slide"
                    animate={{
                      opacity: active ? 1 : 0,
                      x: reduceMotion ? 0 : active ? 0 : index < safeIndex ? -24 : 24,
                    }}
                    className={`review-slide${active ? " is-active" : ""}`}
                    initial={false}
                    key={review.id}
                    role="group"
                    style={{ pointerEvents: active ? "auto" : "none" }}
                    transition={{
                      duration: reduceMotion ? 0 : 0.5,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    <div className="review-slide__inner">
                      <ReviewPortrait
                        imageFailed={failedImages.has(review.id)}
                        onImageError={() =>
                          setFailedImages((previous) => {
                            const next = new Set(previous);
                            next.add(review.id);
                            return next;
                          })
                        }
                        review={review}
                      />
                      <div className="review-slide__body">
                        <div
                          aria-label={`Rated ${review.rating} out of 5 stars`}
                          className="review-rating"
                          role="img"
                        >
                          {Array.from({ length: 5 }, (_, starIndex) => (
                            <Star
                              aria-hidden="true"
                              className={
                                starIndex < review.rating
                                  ? "is-filled"
                                  : "is-empty"
                              }
                              fill={
                                starIndex < review.rating ? "currentColor" : "none"
                              }
                              key={starIndex}
                              size={16}
                              strokeWidth={1.5}
                            />
                          ))}
                          <span className="review-rating__value">
                            {review.rating.toFixed(1)}
                          </span>
                        </div>
                        <Quote
                          aria-hidden="true"
                          className="review-slide__quote-mark"
                          size={38}
                          strokeWidth={1.1}
                        />
                        <blockquote className="review-slide__quote">
                          <p>{review.comment}</p>
                        </blockquote>
                        <footer className="review-slide__author">
                          <cite className="review-slide__name">
                            {review.customerName}
                          </cite>
                          <div className="review-slide__meta">
                            {review.packageName ? (
                              <span className="review-slide__package">
                                {review.packageName}
                              </span>
                            ) : null}
                            <time dateTime={review.createdAt}>
                              {formatReviewDate(review.createdAt)}
                            </time>
                          </div>
                        </footer>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </div>

            {count > 1 ? (
              <div className="reviews-controls">
                <div aria-hidden="true" className="reviews-progress">
                  <span className="reviews-progress__current">
                    {String(safeIndex + 1).padStart(2, "0")}
                  </span>
                  <span className="reviews-progress__line">
                    <span
                      className="reviews-progress__fill"
                      style={{
                        width: `${((safeIndex + 1) / count) * 100}%`,
                      }}
                    />
                  </span>
                  <span className="reviews-progress__total">
                    {String(count).padStart(2, "0")}
                  </span>
                </div>
                <div className="reviews-nav">
                  <button
                    aria-label="Previous review"
                    className="reviews-nav__button"
                    onClick={goToPrevious}
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" size={20} />
                  </button>
                  {!reduceMotion ? (
                    <button
                      aria-label={
                        userPaused ? "Play review slideshow" : "Pause review slideshow"
                      }
                      aria-pressed={userPaused}
                      className="reviews-nav__button reviews-nav__button--small"
                      onClick={() => setUserPaused((paused) => !paused)}
                      type="button"
                    >
                      {userPaused ? (
                        <Play aria-hidden="true" size={14} />
                      ) : (
                        <Pause aria-hidden="true" size={14} />
                      )}
                    </button>
                  ) : null}
                  <button
                    aria-label="Next review"
                    className="reviews-nav__button"
                    onClick={goToNext}
                    type="button"
                  >
                    <ChevronRight aria-hidden="true" size={20} />
                  </button>
                </div>
              </div>
            ) : null}

            <p
              aria-live={autoplayActive ? "off" : "polite"}
              className="sr-only"
            >
              Review {safeIndex + 1} of {count}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
