"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { fetchCategories, fetchPackages, type PackageCategory, type PackageList } from "@/lib/packages";
import { PackageCard } from "./package-card";

export function PackageBrowser({ initialCategory = "" }: { initialCategory?: string }) {
  const [packages, setPackages] = useState<PackageList | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [sort, setSort] = useState<"priceAsc" | "priceDesc">("priceAsc");
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<PackageCategory[]>([]);
  const [categoryError, setCategoryError] = useState("");
  const [applied, setApplied] = useState({ search: "", minPrice: "", maxPrice: "", sort, category: initialCategory });

  useEffect(() => {
    const controller = new AbortController();
    fetchCategories(controller.signal)
      .then(setCategories)
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setCategoryError(cause instanceof Error ? cause.message : "Categories could not be loaded.");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchPackages({ ...applied, page, pageSize: 9 }, controller.signal)
      .then((result) => {
        setError("");
        setPackages(result);
      })
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Packages could not be loaded.");
      });
    return () => controller.abort();
  }, [applied, page]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) {
      setError("Minimum price cannot be greater than maximum price.");
      return;
    }
    setPackages(null);
    setError("");
    setPage(1);
    setApplied({ search: search.trim(), minPrice, maxPrice, sort, category });
  }

  function clearFilters() {
    setSearch("");
    setMinPrice("");
    setMaxPrice("");
    setCategory("");
    setSort("priceAsc");
    setPackages(null);
    setPage(1);
    setApplied({ search: "", minPrice: "", maxPrice: "", sort: "priceAsc", category: "" });
    setError("");
  }

  function changePage(nextPage: number) {
    setPackages(null);
    setPage(nextPage);
  }

  return (
    <>
      <form className="filter-panel" onSubmit={applyFilters}>
        <label className="filter-search">
          <span className="sr-only">Search packages</span>
          <Search size={18} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search catering packages" />
        </label>
        <label className="filter-field">
          <span>Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {categories.map((item) => <option value={item.slug} key={item._id}>{item.name}</option>)}
          </select>
        </label>
        <label className="filter-field">
          <span>Min price / guest</span>
          <input type="number" min="0" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} placeholder="Any" />
        </label>
        <label className="filter-field">
          <span>Max price / guest</span>
          <input type="number" min="0" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} placeholder="Any" />
        </label>
        <label className="filter-field">
          <span>Sort by</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as "priceAsc" | "priceDesc")}>
            <option value="priceAsc">Price: low to high</option>
            <option value="priceDesc">Price: high to low</option>
          </select>
        </label>
        <div className="filter-actions">
          <button className="button button--small" type="submit">Apply filters</button>
          <button className="button button--quiet button--small" onClick={clearFilters} type="button">Clear</button>
        </div>
      </form>
      {categoryError && <p className="notice notice--error" role="status">{categoryError}</p>}
      {packages && <p className="result-count">{packages.total} {packages.total === 1 ? "package" : "packages"} found</p>}
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      {!packages && !error && <div className="package-grid" aria-label="Loading packages" aria-busy="true">{[0, 1, 2].map((item) => <div className="package-skeleton" key={item} />)}</div>}
      {packages && packages.items.length === 0 && <p className="notice">No packages match those filters. Try broadening your search.</p>}
      {packages && packages.items.length > 0 && (
        <>
          <div className="package-grid">
            {packages.items.map((item) => <PackageCard item={item} key={item._id} />)}
          </div>
          <div className="pagination">
            <button className="button button--quiet button--small" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
            <span>Page {packages.page} of {Math.max(packages.totalPages, 1)}</span>
            <button className="button button--quiet button--small" disabled={page >= packages.totalPages} onClick={() => changePage(page + 1)}>Next</button>
          </div>
        </>
      )}
    </>
  );
}
