"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { dashboardApiJson } from "@/lib/dashboard";
import { useAuthSession } from "@/lib/use-auth-session";

interface CategoryRecord {
  _id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  isActive: boolean;
}

interface CategoryPage {
  items: CategoryRecord[];
  pagination: { page: number; totalPages: number; total: number };
}

const blankCategory = { name: "", slug: "", description: "", image: "" };

export function AdminCategoryManagement() {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [form, setForm] = useState(blankCategory);
  const [editingId, setEditingId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const loadKey = JSON.stringify({ page, refreshKey, search, statusFilter });
  const isLoading =
    status === "authenticated" &&
    session?.user.role === "ADMIN" &&
    loadedKey !== loadKey;

  useEffect(() => {
    if (status === "loading" || status === "error") return;
    if (status === "unauthenticated") {
      router.replace(
        loginPathForReturnTo(
          window.location.pathname + window.location.search,
          window.location.origin,
        ),
      );
      return;
    }
    if (session?.user.role !== "ADMIN") router.replace("/unauthorized");
  }, [router, session, status]);

  useEffect(() => {
    if (status !== "authenticated" || session?.user.role !== "ADMIN") return;
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      sort: "nameAsc",
    });
    if (search) params.set("search", search);
    if (statusFilter) params.set("status", statusFilter);
    dashboardApiJson<CategoryPage>(`/admin/categories?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!active) return;
        setCategories(result.items);
        setPageCount(result.pagination.totalPages);
        setErrorMessage("");
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error ? error.message : "Categories could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadedKey(loadKey);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadKey, page, refreshKey, search, session, status, statusFilter]);

  function resetForm() {
    setForm(blankCategory);
    setEditingId("");
    setErrorMessage("");
  }

  function editCategory(category: CategoryRecord) {
    setEditingId(category._id);
    setForm({
      name: category.name,
      slug: category.slug,
      description: category.description ?? "",
      image: category.image ?? "",
    });
    setErrorMessage("");
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage("");
    setNotice("");
    try {
      const response = await authenticatedApiFetch(
        `/admin/categories${editingId ? `/${encodeURIComponent(editingId)}` : ""}`,
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...form,
            name: form.name.trim(),
            slug: form.slug.trim(),
            description: form.description.trim(),
            image: form.image.trim(),
          }),
        },
      );
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (!result.success) throw new Error(result.message ?? "Category could not be saved.");
      setNotice(editingId ? "Category updated." : "Category created.");
      resetForm();
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Category could not be saved.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function setCategoryStatus(category: CategoryRecord, isActive: boolean) {
    if (!isActive && !window.confirm(`Deactivate "${category.name}"?`)) return;
    setErrorMessage("");
    setNotice("");
    try {
      if (!isActive) {
        await authenticatedApiFetch(
          `/admin/categories/${encodeURIComponent(category._id)}`,
          { method: "DELETE" },
        );
      } else {
        const response = await authenticatedApiFetch(
          `/admin/categories/${encodeURIComponent(category._id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isActive: true }),
          },
        );
        const result = (await response.json()) as {
          success?: boolean;
          message?: string;
        };
        if (!result.success) {
          throw new Error(result.message ?? "Category status could not be changed.");
        }
      }
      setNotice(`Category ${isActive ? "activated" : "deactivated"}.`);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Category status could not be changed.",
      );
    }
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || session?.user.role !== "ADMIN") {
    return <AuthSessionLoading message="Checking administrator access..." />;
  }

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <Link className="back-link" href="/dashboard/admin">
          <ArrowLeft aria-hidden="true" size={16} /> Dashboard overview
        </Link>
        <div className="booking-center__heading">
          <div>
            <span className="eyebrow">Administrator workspace</span>
            <h1>Category management</h1>
          </div>
        </div>
        <form
          className="management-filters"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setSearch(searchInput.trim());
          }}
        >
          <label>
            Search categories
            <input
              maxLength={100}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Category name"
              value={searchInput}
            />
          </label>
          <label>
            Status
            <select
              onChange={(event) => {
                setPage(1);
                setStatusFilter(event.target.value);
              }}
              value={statusFilter}
            >
              <option value="">All categories</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <button className="button button--small" type="submit">Search</button>
        </form>

        {errorMessage ? (
          <p className="notice notice--error" role="alert">
            {errorMessage}{" "}
            <button
              className="text-button"
              onClick={() => setRefreshKey((value) => value + 1)}
              type="button"
            >
              Retry
            </button>
          </p>
        ) : null}
        {notice ? <p className="notice management-success" role="status">{notice}</p> : null}

        <section className="management-panel">
          <h2>{editingId ? "Edit category" : "Create category"}</h2>
          <form className="management-form" onSubmit={(event) => void saveCategory(event)}>
            <label>
              Name
              <input
                maxLength={80}
                minLength={2}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                required
                value={form.name}
              />
            </label>
            <label>
              Slug
              <input
                maxLength={100}
                onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value }))}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                required
                value={form.slug}
              />
            </label>
            <label className="management-form__wide">
              Description
              <textarea
                maxLength={500}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                rows={3}
                value={form.description}
              />
            </label>
            <label className="management-form__wide">
              Image URL
              <input
                maxLength={1000}
                onChange={(event) => setForm((current) => ({ ...current, image: event.target.value }))}
                value={form.image}
              />
            </label>
            <div className="management-form__actions">
              <button className="button" disabled={isSaving} type="submit">
                {isSaving ? "Saving..." : editingId ? "Save changes" : "Create category"}
              </button>
              {editingId ? (
                <button className="button button--quiet" onClick={resetForm} type="button">
                  Cancel edit
                </button>
              ) : null}
            </div>
          </form>
        </section>

        <section className="management-panel">
          <h2>Categories</h2>
          {isLoading ? (
            <p className="notice" role="status">Loading categories...</p>
          ) : categories.length === 0 ? (
            <p className="notice">No categories match these filters.</p>
          ) : (
            <div className="management-record-list">
              {categories.map((category) => (
                <article className="management-record" key={category._id}>
                  <div className="management-record__heading">
                    <div>
                      <span className="eyebrow">{category.slug}</span>
                      <h3>{category.name}</h3>
                    </div>
                    <span className={`booking-status ${category.isActive ? "booking-status--confirmed" : "booking-status--cancelled"}`}>
                      {category.isActive ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <p className="management-record__description">
                    {category.description || "No description"}
                  </p>
                  <div className="management-actions">
                    <button
                      className="button button--quiet button--small"
                      onClick={() => editCategory(category)}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="button button--quiet button--small"
                      onClick={() => void setCategoryStatus(category, !category.isActive)}
                      type="button"
                    >
                      {category.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
          {pageCount > 1 ? (
            <nav className="booking-pagination" aria-label="Category pages">
              <button
                className="button button--quiet button--small"
                disabled={page <= 1 || isLoading}
                onClick={() => setPage((value) => value - 1)}
                type="button"
              >
                <ArrowLeft aria-hidden="true" size={15} /> Previous
              </button>
              <span>Page {page} of {pageCount}</span>
              <button
                className="button button--quiet button--small"
                disabled={page >= pageCount || isLoading}
                onClick={() => setPage((value) => value + 1)}
                type="button"
              >
                Next <ArrowRight aria-hidden="true" size={15} />
              </button>
            </nav>
          ) : null}
        </section>
      </div>
    </main>
  );
}
