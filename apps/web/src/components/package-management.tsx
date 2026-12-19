"use client";

import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { ImageUploadField } from "@/components/image-upload-field";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { dashboardApiJson } from "@/lib/dashboard";
import { formatPrice } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

interface PackageCategory {
  _id: string;
  name: string;
  slug: string;
}

interface ManagerOption {
  id: string;
  name: string;
  email: string;
}

interface MenuDraft {
  name: string;
  description: string;
  foodCategory: "Appetizer" | "Main Course" | "Dessert" | "Beverage" | "Other";
}

interface ManagedPackage {
  _id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  categoryId: string | PackageCategory;
  managerId: string;
  pricePerPerson: number;
  minimumGuests: number;
  menuItems: MenuDraft[];
  additionalInfo: string;
  isAvailable: boolean;
  isVisible: boolean;
  isFeatured: boolean;
  isDeleted?: boolean;
}

interface PageResult<T> {
  items: T[];
  pagination: { page: number; totalPages: number; total: number };
}

interface PackageForm {
  name: string;
  description: string;
  image: string;
  categoryId: string;
  managerId: string;
  pricePerPerson: string;
  minimumGuests: string;
  additionalInfo: string;
  isAvailable: boolean;
  isVisible: boolean;
  isFeatured: boolean;
}

const blankForm: PackageForm = {
  name: "",
  description: "",
  image: "",
  categoryId: "",
  managerId: "",
  pricePerPerson: "",
  minimumGuests: "1",
  additionalInfo: "",
  isAvailable: true,
  isVisible: true,
  isFeatured: false,
};

const menuCategories: MenuDraft["foodCategory"][] = [
  "Appetizer",
  "Main Course",
  "Dessert",
  "Beverage",
  "Other",
];

function categoryIdFor(item: ManagedPackage): string {
  return typeof item.categoryId === "string"
    ? item.categoryId
    : item.categoryId._id;
}

export function PackageManagement({ role }: { role: "MANAGER" | "ADMIN" }) {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [packages, setPackages] = useState<ManagedPackage[]>([]);
  const [categories, setCategories] = useState<PackageCategory[]>([]);
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [form, setForm] = useState<PackageForm>(blankForm);
  const [menuItems, setMenuItems] = useState<MenuDraft[]>([]);
  const [editingId, setEditingId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const roleAllowed = session?.user.role === role;
  const loadKey = JSON.stringify({ page, refreshKey, search, statusFilter });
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

  const loadFormOptions = useCallback(async (signal: AbortSignal) => {
    if (role === "ADMIN") {
      const [categoryResult, managerResult] = await Promise.all([
        dashboardApiJson<PageResult<PackageCategory>>(
          "/admin/categories?status=active&page=1&pageSize=50",
          { signal },
        ),
        dashboardApiJson<PageResult<ManagerOption>>(
          "/admin/users?role=MANAGER&status=active&page=1&pageSize=50",
          { signal },
        ),
      ]);
      return { categories: categoryResult.items, managers: managerResult.items };
    } else {
      const response = await authenticatedApiFetch("/categories", { signal });
      const result = (await response.json()) as {
        success?: boolean;
        data?: PackageCategory[];
        message?: string;
      };
      if (!result.success || !result.data) {
        throw new Error(result.message ?? "Categories could not be loaded.");
      }
      return { categories: result.data, managers: [] };
    }
  }, [role]);

  useEffect(() => {
    if (status !== "authenticated" || !roleAllowed) return;
    const controller = new AbortController();
    void loadFormOptions(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setCategories(result.categories);
        setManagers(result.managers);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setErrorMessage(
            error instanceof Error ? error.message : "Package options could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [loadFormOptions, roleAllowed, status]);

  useEffect(() => {
    if (status !== "authenticated" || !roleAllowed) return;
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      sort: "updatedDesc",
    });
    if (search) params.set("search", search);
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
  }, [loadKey, page, refreshKey, role, roleAllowed, search, session, status, statusFilter]);

  function resetForm() {
    setForm(blankForm);
    setMenuItems([]);
    setEditingId("");
    setErrorMessage("");
  }

  function beginEdit(item: ManagedPackage) {
    setEditingId(item._id);
    setForm({
      name: item.name,
      description: item.description,
      image: item.image ?? "",
      categoryId: categoryIdFor(item),
      managerId: item.managerId,
      pricePerPerson: String(item.pricePerPerson),
      minimumGuests: String(item.minimumGuests),
      additionalInfo: item.additionalInfo ?? "",
      isAvailable: item.isAvailable,
      isVisible: item.isVisible,
      isFeatured: item.isFeatured,
    });
    setMenuItems(item.menuItems.map((menuItem) => ({ ...menuItem })));
    setErrorMessage("");
  }

  async function submitPackage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pricePerPerson = Number(form.pricePerPerson);
    const minimumGuests = Number(form.minimumGuests);
    if (!Number.isFinite(pricePerPerson) || pricePerPerson < 1) {
      setErrorMessage("Enter a valid per-person price.");
      return;
    }
    if (!Number.isInteger(minimumGuests) || minimumGuests < 1 || minimumGuests > 5000) {
      setErrorMessage("Minimum guest count must be between 1 and 5,000.");
      return;
    }
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      image: form.image.trim(),
      categoryId: form.categoryId,
      pricePerPerson,
      minimumGuests,
      menuItems,
      additionalInfo: form.additionalInfo.trim(),
      isAvailable: form.isAvailable,
      isVisible: form.isVisible,
      ...(role === "ADMIN" ? { isFeatured: form.isFeatured } : {}),
      ...(!editingId && role === "ADMIN" ? { managerId: form.managerId } : {}),
    };
    if (role === "ADMIN" && !editingId && !form.managerId) {
      setErrorMessage("Choose the manager assigned to this package.");
      return;
    }
    setIsSaving(true);
    setErrorMessage("");
    setNotice("");
    try {
      const response = await authenticatedApiFetch(
        `/${role === "ADMIN" ? "admin" : "manager"}/packages${
          editingId ? `/${encodeURIComponent(editingId)}` : ""
        }`,
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (!result.success) throw new Error(result.message ?? "Package could not be saved.");
      setNotice(editingId ? "Package updated." : "Package created.");
      resetForm();
      setPage(1);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Package could not be saved.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function archivePackage(item: ManagedPackage) {
    if (!window.confirm(`Archive "${item.name}"? Existing booking history will be preserved.`)) {
      return;
    }
    setErrorMessage("");
    setNotice("");
    try {
      await authenticatedApiFetch(
        `/${role === "ADMIN" ? "admin" : "manager"}/packages/${encodeURIComponent(item._id)}`,
        { method: "DELETE" },
      );
      setNotice(`Archived "${item.name}".`);
      if (editingId === item._id) resetForm();
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Package could not be archived.",
      );
    }
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !roleAllowed) {
    return <AuthSessionLoading message="Checking package-management access..." />;
  }

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <Link className="back-link" href={`/dashboard/${role.toLowerCase()}`}>
          <ArrowLeft aria-hidden="true" size={16} /> Dashboard overview
        </Link>
        <div className="booking-center__heading">
          <div>
            <span className="eyebrow">{role.toLowerCase()} workspace</span>
            <h1>{role === "ADMIN" ? "Package management" : "My catering packages"}</h1>
          </div>
          <span className="management-total">{total.toLocaleString()} packages</span>
        </div>

        <form className="management-filters" onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setSearch(searchInput.trim());
        }}>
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
            Status
            <select
              onChange={(event) => {
                setPage(1);
                setStatusFilter(event.target.value);
              }}
              value={statusFilter}
            >
              <option value="">All active records</option>
              <option value="active">Available and visible</option>
              <option value="unavailable">Unavailable</option>
              <option value="hidden">Hidden</option>
              {role === "ADMIN" ? <option value="deleted">Archived</option> : null}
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
          <h2>{editingId ? "Edit package" : "Create package"}</h2>
          <form className="management-form" onSubmit={(event) => void submitPackage(event)}>
            <label>
              Package name
              <input
                maxLength={120}
                minLength={2}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                required
                value={form.name}
              />
            </label>
            <label className="management-form__wide">
              Description
              <textarea
                maxLength={3000}
                minLength={10}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                required
                rows={3}
                value={form.description}
              />
            </label>
            <div className="management-form__wide">
              <span className="management-field-label">Package image</span>
              <ImageUploadField
                onChange={(image) => setForm((current) => ({ ...current, image }))}
                packageId={editingId || undefined}
                resourceType="package"
                value={form.image}
              />
            </div>
            <p className="management-form__wide management-help">
              A unique public URL slug is generated from the package name when saved.
              Existing slugs stay stable when a package name changes.
            </p>
            <label>
              Category
              <select
                onChange={(event) => setForm((current) => ({ ...current, categoryId: event.target.value }))}
                required
                value={form.categoryId}
              >
                <option value="">Choose category</option>
                {categories.map((category) => (
                  <option key={category._id} value={category._id}>{category.name}</option>
                ))}
              </select>
            </label>
            {role === "ADMIN" && !editingId ? (
              <label>
                Assigned manager
                <select
                  onChange={(event) => setForm((current) => ({ ...current, managerId: event.target.value }))}
                  required
                  value={form.managerId}
                >
                  <option value="">Choose manager</option>
                  {managers.map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {manager.name} ({manager.email})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              Price per person (BDT)
              <input
                max="10000000"
                min="1"
                onChange={(event) => setForm((current) => ({ ...current, pricePerPerson: event.target.value }))}
                required
                step="0.01"
                type="number"
                value={form.pricePerPerson}
              />
            </label>
            <label>
              Minimum guests
              <input
                max="5000"
                min="1"
                onChange={(event) => setForm((current) => ({ ...current, minimumGuests: event.target.value }))}
                required
                type="number"
                value={form.minimumGuests}
              />
            </label>
            <label className="management-form__wide">
              Additional information
              <textarea
                maxLength={2000}
                onChange={(event) => setForm((current) => ({ ...current, additionalInfo: event.target.value }))}
                rows={2}
                value={form.additionalInfo}
              />
            </label>

            <fieldset className="management-menu">
              <legend>Included menu items</legend>
              {menuItems.map((item, index) => (
                <div className="management-menu__row" key={`menu-${index}`}>
                  <label>
                    Item name
                    <input
                      maxLength={120}
                      onChange={(event) =>
                        setMenuItems((current) =>
                          current.map((entry, itemIndex) =>
                            itemIndex === index
                              ? { ...entry, name: event.target.value }
                              : entry,
                          ),
                        )
                      }
                      required
                      value={item.name}
                    />
                  </label>
                  <label>
                    Food category
                    <select
                      onChange={(event) =>
                        setMenuItems((current) =>
                          current.map((entry, itemIndex) =>
                            itemIndex === index
                              ? { ...entry, foodCategory: event.target.value as MenuDraft["foodCategory"] }
                              : entry,
                          ),
                        )
                      }
                      value={item.foodCategory}
                    >
                      {menuCategories.map((foodCategory) => (
                        <option key={foodCategory} value={foodCategory}>{foodCategory}</option>
                      ))}
                    </select>
                  </label>
                  <label className="management-form__wide">
                    Item description
                    <input
                      maxLength={500}
                      onChange={(event) =>
                        setMenuItems((current) =>
                          current.map((entry, itemIndex) =>
                            itemIndex === index
                              ? { ...entry, description: event.target.value }
                              : entry,
                          ),
                        )
                      }
                      value={item.description}
                    />
                  </label>
                  <button
                    aria-label={`Remove menu item ${item.name || index + 1}`}
                    className="icon-button management-menu__remove"
                    onClick={() =>
                      setMenuItems((current) =>
                        current.filter((_entry, itemIndex) => itemIndex !== index),
                      )
                    }
                    type="button"
                  >
                    <Trash2 aria-hidden="true" size={15} />
                  </button>
                </div>
              ))}
              <button
                className="button button--quiet button--small"
                disabled={menuItems.length >= 50}
                onClick={() =>
                  setMenuItems((current) => [
                    ...current,
                    { name: "", description: "", foodCategory: "Other" },
                  ])
                }
                type="button"
              >
                <Plus aria-hidden="true" size={15} /> Add menu item
              </button>
            </fieldset>

            <div className="management-checkboxes">
              <label>
                <input
                  checked={form.isAvailable}
                  onChange={(event) => setForm((current) => ({ ...current, isAvailable: event.target.checked }))}
                  type="checkbox"
                />
                Available for booking
              </label>
              <label>
                <input
                  checked={form.isVisible}
                  onChange={(event) => setForm((current) => ({ ...current, isVisible: event.target.checked }))}
                  type="checkbox"
                />
                Visible in catalog
              </label>
              {role === "ADMIN" ? (
                <label>
                  <input
                    checked={form.isFeatured}
                    onChange={(event) => setForm((current) => ({ ...current, isFeatured: event.target.checked }))}
                    type="checkbox"
                  />
                  Featured
                </label>
              ) : null}
            </div>
            <div className="management-form__actions">
              <button className="button" disabled={isSaving} type="submit">
                {isSaving ? "Saving..." : editingId ? "Save changes" : "Create package"}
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
          <h2>Packages</h2>
          {isLoading ? (
            <p className="notice" role="status">Loading packages...</p>
          ) : packages.length === 0 ? (
            <p className="notice">No packages match these filters.</p>
          ) : (
            <div className="management-record-list">
              {packages.map((item) => {
                const category =
                  typeof item.categoryId === "string"
                    ? "Category"
                    : item.categoryId.name;
                return (
                  <article className="management-record" key={item._id}>
                    <div className="management-record__heading">
                      <div>
                        <span className="eyebrow">{category}</span>
                        <h3>{item.name}</h3>
                        <p>{formatPrice(item.pricePerPerson)} per person · Minimum {item.minimumGuests} guests</p>
                      </div>
                      <span className={`booking-status ${item.isAvailable && item.isVisible ? "booking-status--confirmed" : "booking-status--pending"}`}>
                        {item.isDeleted ? "Archived" : item.isAvailable && item.isVisible ? "Active" : "Not public"}
                      </span>
                    </div>
                    <p className="management-record__description">{item.description}</p>
                    <details>
                      <summary>View menu ({item.menuItems.length} items)</summary>
                      {item.menuItems.length > 0 ? (
                        <ul>
                          {item.menuItems.map((menuItem, index) => (
                            <li key={`${menuItem.name}-${index}`}>
                              <strong>{menuItem.name}</strong> · {menuItem.foodCategory}
                              {menuItem.description ? ` — ${menuItem.description}` : ""}
                            </li>
                          ))}
                        </ul>
                      ) : <p>No menu items listed.</p>}
                    </details>
                    <div className="management-actions">
                      <button
                        className="button button--quiet button--small"
                        onClick={() => beginEdit(item)}
                        type="button"
                      >
                        Edit package
                      </button>
                      {!item.isDeleted ? (
                        <button
                          className="button button--quiet button--small management-danger"
                          onClick={() => void archivePackage(item)}
                          type="button"
                        >
                          Archive
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {pageCount > 1 ? (
            <nav className="booking-pagination" aria-label="Package pages">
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
