"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { fetchPackages, type PackageList } from "@/lib/packages";
import { PackageCard } from "./package-card";

export function FeaturedPackages() {
  const [packages, setPackages] = useState<PackageList | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchPackages({ featured: true, pageSize: 3 }, controller.signal)
      .then(setPackages)
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Featured packages could not be loaded.");
      });

    return () => controller.abort();
  }, []);

  return (
    <section className="section section--packages" id="packages">
      <div className="section-heading">
        <div>
          <span className="eyebrow">Made for your table</span>
          <h2>Gather around something <em>delicious.</em></h2>
        </div>
        <Link className="text-link section-heading__link" href="/packages">
          Browse all packages <ArrowRight size={17} />
        </Link>
      </div>
      {!packages && !error && (
        <div className="package-grid" aria-label="Loading featured packages" aria-busy="true">
          {[0, 1, 2].map((item) => <div className="package-skeleton" key={item} />)}
        </div>
      )}
      {error && <p className="notice notice--error" role="status">{error}</p>}
      {packages && packages.items.length === 0 && (
        <p className="notice">New seasonal packages are being prepared. Please check back soon.</p>
      )}
      {packages && packages.items.length > 0 && (
        <div className="package-grid">
          {packages.items.map((item) => <PackageCard item={item} key={item._id} />)}
        </div>
      )}
    </section>
  );
}
