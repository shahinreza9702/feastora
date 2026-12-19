"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { fetchCategories, imageBackground, type PackageCategory } from "@/lib/packages";

export function CategoryShowcase() {
  const [categories, setCategories] = useState<PackageCategory[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchCategories(controller.signal)
      .then(setCategories)
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Categories could not be loaded.");
      });
    return () => controller.abort();
  }, []);

  return (
    <section className="category-section">
      <div className="section section-heading">
        <div>
          <span className="eyebrow">Whatever brings you together</span>
          <h2>Every occasion has <em>its table.</em></h2>
        </div>
        <Link className="text-link section-heading__link" href="/packages">Explore all menus <ArrowUpRight size={16} /></Link>
      </div>
      <div className="category-list">
        {error && <p className="notice notice--error" role="status">{error}</p>}
        {!categories && !error && <p className="notice">Loading catering occasions…</p>}
        {categories && categories.length === 0 && <p className="notice">Catering occasions will appear here as categories are added.</p>}
        {categories?.map((category, index) => (
          <Link className={`category-tile category-tile--${index % 4}`} href={`/packages?category=${encodeURIComponent(category.slug)}`} key={category._id}>
            {category.image && <span className="category-tile__image" style={imageBackground(category.image)} />}
            <span className="category-tile__name">{category.name}</span>
            <ArrowUpRight size={17} />
          </Link>
        ))}
      </div>
    </section>
  );
}
