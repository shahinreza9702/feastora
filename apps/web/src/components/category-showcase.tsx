"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  fetchCategories,
  imageBackground,
  type PackageCategory,
} from "@/lib/packages";

const popularCategories: PackageCategory[] = [
  {
    _id: "popular-wedding",
    name: "Wedding",
    slug: "wedding",
    description: "Menus for ceremonies, receptions, and family celebrations.",
  },
  {
    _id: "popular-corporate",
    name: "Corporate",
    slug: "corporate",
    description: "Reliable catering for meetings, launches, and team events.",
  },
  {
    _id: "popular-birthday",
    name: "Birthday Party",
    slug: "birthday-party",
    description: "Crowd-pleasing menus for milestone and family birthdays.",
  },
  {
    _id: "popular-outdoor",
    name: "Outdoor Event",
    slug: "outdoor-event",
    description: "Easy-to-serve menus for garden parties and outdoor gatherings.",
  },
  {
    _id: "popular-family",
    name: "Family Gathering",
    slug: "family-gathering",
    description: "Generous shared dishes for reunions and time together.",
  },
];

export function CategoryShowcase() {
  const [categories, setCategories] = useState<PackageCategory[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchCategories(controller.signal)
      .then((result) => {
        setCategories(result);
        setError("");
      })
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(
          cause instanceof Error ? cause.message : "Categories could not be loaded.",
        );
      });
    return () => controller.abort();
  }, []);

  const isLoading = categories === null && !error;
  const displayedCategories =
    categories && categories.length > 0 ? categories : popularCategories;

  return (
    <section className="category-section" id="categories">
      <div className="section section-heading">
        <div>
          <span className="eyebrow">Whatever brings you together</span>
          <h2>
            Every occasion has <em>its table.</em>
          </h2>
        </div>
        <Link className="text-link section-heading__link" href="/packages">
          Explore all menus <ArrowUpRight size={16} />
        </Link>
      </div>
      {error ? (
        <p className="section notice notice--error" role="status">
          {error} Showing popular occasions instead.
        </p>
      ) : null}
      {isLoading ? (
        <p className="section notice" role="status">
          Loading catering occasions…
        </p>
      ) : null}
      <div className="category-list" aria-busy={isLoading}>
        {!isLoading
          ? displayedCategories.map((category, index) => (
              <Link
                className={`category-tile category-tile--${index % 4}`}
                href={`/packages?category=${encodeURIComponent(category.slug)}`}
                key={category._id}
              >
                {category.image && imageBackground(category.image) ? (
                  <span
                    className="category-tile__image"
                    style={imageBackground(category.image)}
                  />
                ) : null}
                <span className="category-tile__content">
                  <span className="category-tile__name">{category.name}</span>
                  {category.description ? (
                    <span className="category-tile__description">
                      {category.description}
                    </span>
                  ) : null}
                </span>
                <ArrowUpRight aria-hidden="true" size={17} />
              </Link>
            ))
          : Array.from({ length: 5 }, (_, index) => (
              <span
                aria-hidden="true"
                className="category-tile category-tile--skeleton"
                key={index}
              />
            ))}
      </div>
    </section>
  );
}
