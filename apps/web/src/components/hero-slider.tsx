"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from "lucide-react";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";

interface HeroSlide {
  id: string;
  label: string;
  eyebrow: string;
  title: ReactNode;
  description: string;
  image: string;
  alt: string;
}

const slides: HeroSlide[] = [
  {
    id: "wedding",
    label: "Weddings",
    eyebrow: "Weddings & Celebrations",
    title: (
      <>
        Make Room for <em>Memories.</em>
      </>
    ),
    description:
      "Exceptional catering for the moments that deserve to be shared.",
    image: "/images/hero-wedding.jpg",
    alt: "A wedding reception table set with flowers, glassware and warm candlelight",
  },
  {
    id: "corporate",
    label: "Corporate",
    eyebrow: "Corporate Gatherings",
    title: (
      <>
        Gather Around <em>Great Food.</em>
      </>
    ),
    description:
      "Thoughtfully prepared catering for meetings, milestones and meaningful connections.",
    image: "/images/hero-corporate.jpg",
    alt: "A plated lunch of salmon, herbs and seasonal vegetables",
  },
  {
    id: "celebration",
    label: "Celebrations",
    eyebrow: "Birthdays & Family",
    title: (
      <>
        Celebrate <em>Every Moment.</em>
      </>
    ),
    description:
      "Delicious food and memorable experiences, made for the people who matter.",
    image: "/images/hero-celebration.jpg",
    alt: "Family and friends sharing a long table of food at an outdoor celebration",
  },
];

const AUTOPLAY_DELAY = 6500;

type CopyCustom = {
  direction: number;
  reduceMotion: boolean;
};

const copyVariants = {
  enter: ({ direction, reduceMotion }: CopyCustom) => ({
    opacity: 0,
    x: reduceMotion ? 0 : direction > 0 ? 34 : -34,
  }),
  center: { opacity: 1, x: 0 },
  exit: ({ direction, reduceMotion }: CopyCustom) => ({
    opacity: 0,
    x: reduceMotion ? 0 : direction > 0 ? -24 : 24,
  }),
};

export function HeroSlider() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const reduceMotion = usePrefersReducedMotion();

  const slideCount = slides.length;
  const activeSlide = slides[activeIndex] ?? slides[0]!;
  const autoplayActive =
    !reduceMotion && !hovered && !focused && !userPaused && slideCount > 1;

  useEffect(() => {
    if (!autoplayActive) return;
    const timer = window.setTimeout(() => {
      setDirection(1);
      setActiveIndex((current) => (current + 1) % slideCount);
    }, AUTOPLAY_DELAY);
    return () => window.clearTimeout(timer);
  }, [activeIndex, autoplayActive, slideCount]);

  function showSlide(nextIndex: number, nextDirection: number) {
    if (nextIndex === activeIndex) return;
    setDirection(nextDirection);
    setActiveIndex(((nextIndex % slideCount) + slideCount) % slideCount);
  }

  function goToPrevious() {
    setDirection(-1);
    setActiveIndex((current) => (current - 1 + slideCount) % slideCount);
  }

  function goToNext() {
    setDirection(1);
    setActiveIndex((current) => (current + 1) % slideCount);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToPrevious();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goToNext();
    }
  }

  function handleTouchStart(event: TouchEvent<HTMLElement>) {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLElement>) {
    const startX = touchStartX.current;
    touchStartX.current = null;
    if (startX === null) return;
    const endX = event.changedTouches[0]?.clientX;
    if (endX === undefined) return;
    const delta = endX - startX;
    if (Math.abs(delta) < 48) return;
    if (delta < 0) {
      goToNext();
    } else {
      goToPrevious();
    }
  }

  return (
    <section
      aria-label="Feastora catering highlights"
      aria-roledescription="carousel"
      className="hero"
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      onFocusCapture={() => setFocused(true)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onTouchEnd={handleTouchEnd}
      onTouchStart={handleTouchStart}
    >
      <div className="hero__media" aria-hidden="true">
        {slides.map((slide, index) => {
          const active = index === activeIndex;
          return (
            <motion.div
              animate={{
                opacity: active ? 1 : 0,
                scale: active && !reduceMotion ? 1.06 : 1,
              }}
              aria-hidden={!active}
              className="hero__image-layer"
              initial={false}
              key={slide.id}
              transition={{
                opacity: {
                  duration: reduceMotion ? 0 : 1.15,
                  ease: "easeInOut",
                },
                scale: active && !reduceMotion
                  ? { duration: AUTOPLAY_DELAY / 1000 + 1.5, ease: "linear" }
                  : { duration: reduceMotion ? 0 : 1.15, ease: "easeInOut" },
              }}
            >
              <Image
                alt={slide.alt}
                className="hero__image"
                fetchPriority={index === 0 ? "high" : "auto"}
                fill
                loading="eager"
                preload={index === 0}
                sizes="100vw"
                src={slide.image}
              />
            </motion.div>
          );
        })}
      </div>
      <div className="hero__shade" aria-hidden="true" />

      <div className="hero__content">
        <AnimatePresence
          custom={{ direction, reduceMotion } satisfies CopyCustom}
          initial={false}
          mode="wait"
        >
          <motion.div
            animate="center"
            className="hero__copy"
            custom={{ direction, reduceMotion } satisfies CopyCustom}
            exit="exit"
            initial="enter"
            key={activeSlide.id}
            transition={{
              duration: reduceMotion ? 0 : 0.45,
              ease: [0.22, 1, 0.36, 1],
            }}
            variants={copyVariants}
          >
            <span className="hero__label">
              <span aria-hidden="true" />
              {activeSlide.eyebrow}
            </span>
            <h1>{activeSlide.title}</h1>
            <p>{activeSlide.description}</p>
            <div className="hero__actions">
              <Link className="button button--light" href="/packages">
                Explore Catering Services <ArrowRight aria-hidden="true" size={17} />
              </Link>
              <Link className="hero__secondary" href="/contact?subject=PARTNER">
                Become a Catering Partner <ArrowRight aria-hidden="true" size={16} />
              </Link>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="hero__controls">
        <div className="hero__indicators" aria-label="Choose a hero slide">
          {slides.map((slide, index) => {
            const active = index === activeIndex;
            return (
              <button
                aria-current={active ? "true" : undefined}
                aria-label={`Show slide ${index + 1} of ${slideCount}: ${slide.label}`}
                className={`hero__indicator${active ? " is-active" : ""}`}
                key={slide.id}
                onClick={() => showSlide(index, index > activeIndex ? 1 : -1)}
                type="button"
              >
                <span className="hero__indicator-line" aria-hidden="true" />
                <span className="hero__indicator-label" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
              </button>
            );
          })}
        </div>

        <div className="hero__navigation">
          <div className="hero__arrows">
            <button
              aria-label="Previous slide"
              className="hero__arrow"
              onClick={goToPrevious}
              type="button"
            >
              <ChevronLeft aria-hidden="true" size={20} />
            </button>
            <button
              aria-label="Next slide"
              className="hero__arrow"
              onClick={goToNext}
              type="button"
            >
              <ChevronRight aria-hidden="true" size={20} />
            </button>
          </div>
          {!reduceMotion ? (
            <button
              aria-label={userPaused ? "Play slideshow" : "Pause slideshow"}
              aria-pressed={userPaused}
              className="hero__arrow hero__pause"
              onClick={() => setUserPaused((paused) => !paused)}
              type="button"
            >
              {userPaused ? (
                <Play aria-hidden="true" size={15} />
              ) : (
                <Pause aria-hidden="true" size={15} />
              )}
            </button>
          ) : null}
        </div>
      </div>

      <p aria-live={autoplayActive ? "off" : "polite"} className="sr-only">
        Slide {activeIndex + 1} of {slideCount}: {activeSlide.label}
      </p>
    </section>
  );
}
