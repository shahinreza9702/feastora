"use client";

import { ArrowLeft, ArrowRight, MoreHorizontal, PackagePlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast-provider";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { dashboardApiJson } from "@/lib/dashboard";
import { formatPrice, imageBackground } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

interface PackageCategory {
  _id: string;
  name: string;
  slug: string;
}

interface ManagedPackage {
  _id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  categoryId: string | PackageCategory;
  managerId: string;
  manager?: { id: string; name: string } | null;
  pricePerPerson: number;
  minimumGuests: number;
  menuItems: Array<{ name: string; foodCategory: string; description?: string; image?: string }>;
  isAvailable: boolean;
  isVisible: boolean;
  isDeleted?: boolean;
  createdAt?: string;
}

interface PageResult<T> {
  items: T[];
  pagination: { page: number; totalPages: number; total: number };
}

type PackageStatus = "" | "active" | "unavailable" | "hidden" | "deleted";
type PackageSort = "updatedDesc" | "nameAsc" | "priceAsc" | "priceDesc";

function packageStatus(item: ManagedPackage): string {
  if (item.isDeleted) return "Archived";
  if (!item.isAvailable) return "Unavailable";
  if (!item.isVisible) return "Hidden";
  return "Available";
}

function categoryName(item: ManagedPackage): string {
  return typeof item.categoryId === "string" ? "Category" : item.categoryId.name;
}

function formatCreatedAt(value?: string): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

export function PackageManagement({ role }: { role: "MANAGER" | "ADMIN" }) {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [archiveTarget, setArchiveTarget] = useState<ManagedPackage | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [packages, setPackages] = useState<ManagedPackage[]>([]);
  const [categories, setCategories] = useState<PackageCategory[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<PackageStatus>("");
  const [sort, setSort] = useState<PackageSort>("updatedDesc");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [categoryErrorMessage, setCategoryErrorMessage] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const roleAllowed = session?.user.role === role;
  const listPath = `/dashboard/${role.toLowerCase()}/packages`;
  const loadKey = JSON.stringify({
    categoryFilter,
    page,
    refreshKey,
    search,
    sort,
    statusFilter,
  });
  const isLoading = roleAllowed && loadedKey !== loadKey;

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
    if (!roleAllowed) router.replace("/unauthorized");
  }, [roleAllowed, router, status]);

  useEffect(() => {
    if (status !== "authenticated" || !roleAllowed) return;
    const controller = new AbortController();
    const path =
      role === "ADMIN"
        ? "/admin/categories?status=active&page=1&pageSize=50"
        : "/categories";
    dashboardApiJson<PageResult<PackageCategory> | PackageCategory[]>(path, {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setCategories(Array.isArray(result) ? result : result.items);
        setCategoryErrorMessage("");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setCategoryErrorMessage(
            error instanceof Error ? error.message : "Categories could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [refreshKey, role, roleAllowed, status]);

  useEffect(() => {
    if (status !== "authenticated" || !roleAllowed) return;
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      sort,
    });
    if (search) params.set("search", search);
    if (categoryFilter) params.set("categoryId", categoryFilter);
    if (statusFilter) params.set("status", statusFilter);
    dashboardApiJson<PageResult<ManagedPackage>>(
      `/${role === "ADMIN" ? "admin" : "manager"}/packages?${params.toString()}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!active) return;
        setPackages(result.items);
        setPageCount(result.pagination.totalPages);
        setTotal(result.pagination.total);
        setErrorMessage("");
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error ? error.message : "Packages could not be loaded.",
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
  }, [
    categoryFilter,
    loadKey,
    page,
    role,
    roleAllowed,
    search,
    sort,
    status,
    statusFilter,
  ]);

  async function archivePackage() {
    const item = archiveTarget;
    if (!item) return;
    setIsArchiving(true);
    setErrorMessage("");
    try {
      const response = await authenticatedApiFetch(
        `/${role === "ADMIN" ? "admin" : "manager"}/packages/${encodeURIComponent(item._id)}`,
        { method: "DELETE" },
      );
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (!result.success) {
        throw new Error(result.message ?? "Package could not be archived.");
      }
      toast.success(`"${item.name}" was archived.`);
      setArchiveTarget(null);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Package could not be archived.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsArchiving(false);
    }
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !roleAllowed) {
    return <AuthSessionLoading message="Checking package-management access..." />;
  }

  return (
    <main className="package-management-page">
      <header className="package-management-heading">
        <div>
          <span className="eyebrow">{role === "ADMIN" ? "Administrator workspace" : "Manager workspace"}</span>
          <h2>{role === "ADMIN" ? "Package management" : "My catering packages"}</h2>
          <p>Find, review, and maintain your catering packages.</p>
        </div>
        <Link className="button" href={`${listPath}/create`}>
          <PackagePlus aria-hidden="true" size={17} /> Create package
        </Link>
      </header>

      <form className="management-filters package-management-filters" onSubmit={applySearch}>
        <label>
          Search packages
          <input
            maxLength={100}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Package name"
            value={searchInput}
          />
        </label>
        <label>
          Category
          <select
            onChange={(event) => {
              setPage(1);
              setCategoryFilter(event.target.value);
            }}
            value={categoryFilter}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category._id} value={category._id}>{category.name}</option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            onChange={(event) => {
              setPage(1);
              setStatusFilter(event.target.value as PackageStatus);
            }}
            value={statusFilter}
          >
            <option value="">All records</option>
            <option value="active">Available</option>
            <option value="unavailable">Unavailable</option>
            <option value="hidden">Hidden</option>
            {role === "ADMIN" ? <option value="deleted">Archived</option> : null}
          </select>
        </label>
        <label>
          Sort by
          <select
            onChange={(event) => {
              setPage(1);
              setSort(event.target.value as PackageSort);
            }}
            value={sort}
          >
            <option value="updatedDesc">Recently updated</option>
            <option value="nameAsc">Name</option>
            <option value="priceAsc">Price: low to high</option>
            <option value="priceDesc">Price: high to low</option>
          </select>
        </label>
        <button className="button button--small" type="submit">Search</button>
      </form>

      <div className="package-management-summary">
        <span>{total.toLocaleString()} {total === 1 ? "package" : "packages"}</span>
      </div>
      {errorMessage || categoryErrorMessage ? (
        <p className="notice notice--error" role="alert">
          {errorMessage || categoryErrorMessage}{" "}
          <button
            className="text-button"
            onClick={() => setRefreshKey((value) => value + 1)}
            type="button"
          >
            Retry
          </button>
        </p>
      ) : null}

      {isLoading ? (
        <div aria-label="Loading packages" className="package-management-grid" role="status">
          {Array.from({ length: 4 }, (_, index) => (
            <div aria-hidden="true" className="package-management-skeleton" key={index}>
              <span />
              <div><i /><i /><i /></div>
            </div>
          ))}
        </div>
      ) : errorMessage ? null : packages.length === 0 ? (
        <section className="package-management-empty">
          <PackagePlus aria-hidden="true" size={28} />
          <h3>{search || categoryFilter || statusFilter ? "No packages match these filters" : "No packages yet"}</h3>
          <p>{search || categoryFilter || statusFilter ? "Try changing the search or filters." : "Create a package to start building your catering catalog."}</p>
          {!search && !categoryFilter && !statusFilter ? (
            <Link className="button button--small" href={`${listPath}/create`}>Create package</Link>
          ) : null}
        </section>
      ) : (
        <div className="package-management-grid">
          {packages.map((item) => {
            const photo = imageBackground(item.image);
            const itemPath = `${listPath}/${encodeURIComponent(item._id)}/edit`;
            return (
              <article className="package-management-card" key={item._id}>
                <div
                  aria-label={photo ? `${item.name} package image` : undefined}
                  className={`package-management-card__image${photo ? "" : " package-management-card__image--empty"}`}
                  role={photo ? "img" : undefined}
                  style={photo}
                >
                  {!photo ? <span aria-hidden="true">Feastora</span> : null}
                </div>
                <div className="package-management-card__body">
                  <div className="package-management-card__title">
                    <div>
                      <span className="eyebrow">{categoryName(item)}</span>
                      <h3>{item.name}</h3>
                    </div>
                    <span className={`booking-status ${item.isAvailable && item.isVisible && !item.isDeleted ? "booking-status--confirmed" : "booking-status--pending"}`}>
                      {packageStatus(item)}
                    </span>
                  </div>
                  <p className="package-management-card__price">{formatPrice(item.pricePerPerson)} <span>per person</span></p>
                  <p className="package-management-card__meta">
                    {item.minimumGuests} minimum guests · {item.menuItems.length} menu items
                  </p>
                  <p className="package-management-card__meta">
                    {role === "ADMIN" && item.manager ? (
                      <>Owner: {item.manager.name} · </>
                    ) : role === "ADMIN" ? (
                      <>Owner ID: {item.managerId} · </>
                    ) : null}
                    Created {formatCreatedAt(item.createdAt)}
                  </p>
                  <details className="package-management-actions">
                    <summary aria-label={`Actions for ${item.name}`}>
                      <MoreHorizontal aria-hidden="true" size={19} />
                    </summary>
                    <div>
                      {!item.isDeleted ? (
                        <>
                          <Link href={`/packages/${encodeURIComponent(item.slug || item._id)}`}>View package</Link>
                          <Link href={itemPath}>Edit package</Link>
                          <button
                            className="management-danger"
                            onClick={() => setArchiveTarget(item)}
                            type="button"
                          >
                            Archive package
                          </button>
                        </>
                      ) : <span>Archived packages cannot be edited.</span>}
                    </div>
                  </details>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {pageCount > 1 ? (
        <nav aria-label="Package pages" className="booking-pagination">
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
      <ConfirmDialog
        busy={isArchiving}
        confirmLabel="Archive package"
        description={
          <p>
            Archive &ldquo;{archiveTarget?.name ?? "this package"}&rdquo;? It will be hidden from
            the catalog while existing booking history is preserved.
          </p>
        }
        destructive
        onClose={() => {
          if (!isArchiving) setArchiveTarget(null);
        }}
        onConfirm={() => void archivePackage()}
        open={Boolean(archiveTarget)}
        title="Archive this package?"
      />
    </main>
  );
}
