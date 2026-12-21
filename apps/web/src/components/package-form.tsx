"use client";

import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ImageUploadField } from "@/components/image-upload-field";
import { useToast } from "@/components/toast-provider";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { dashboardApiJson } from "@/lib/dashboard";
import { useAuthSession } from "@/lib/use-auth-session";

type FoodCategory = "Appetizer" | "Main Course" | "Dessert" | "Beverage" | "Other";

interface MenuItemDraft {
  name: string;
  description: string;
  image: string;
  foodCategory: FoodCategory;
}

interface PackageCategory {
  _id: string;
  name: string;
}

interface ManagerOption {
  id: string;
  name: string;
  email: string;
}

interface PackageRecord {
  _id: string;
  name: string;
  description: string;
  image: string;
  gallery?: string[];
  categoryId: string | { _id: string };
  managerId: string;
  pricePerPerson: number;
  minimumGuests: number;
  menuItems: MenuItemDraft[];
  additionalInfo: string;
  isAvailable: boolean;
  isVisible: boolean;
  isFeatured: boolean;
}

interface PackageFormValues {
  name: string;
  description: string;
  image: string;
  gallery: string[];
  categoryId: string;
  managerId: string;
  pricePerPerson: string;
  minimumGuests: string;
  additionalInfo: string;
  isAvailable: boolean;
  isVisible: boolean;
  isFeatured: boolean;
}

interface FormErrors {
  [field: string]: string;
}

interface PageResult<T> {
  items: T[];
  pagination: { page: number; totalPages: number; total: number };
}

const blankForm: PackageFormValues = {
  name: "",
  description: "",
  image: "",
  gallery: [],
  categoryId: "",
  managerId: "",
  pricePerPerson: "",
  minimumGuests: "1",
  additionalInfo: "",
  isAvailable: true,
  isVisible: true,
  isFeatured: false,
};

const foodCategories: FoodCategory[] = [
  "Appetizer",
  "Main Course",
  "Dessert",
  "Beverage",
  "Other",
];

function packageRoot(role: "ADMIN" | "MANAGER"): string {
  return `/dashboard/${role.toLowerCase()}/packages`;
}

function categoryIdFor(item: PackageRecord): string {
  return typeof item.categoryId === "string" ? item.categoryId : item.categoryId._id;
}

function isValidRemoteImageUrl(value: string): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function fieldError(errors: FormErrors, field: string) {
  return errors[field] ? (
    <span className="package-form__field-error" id={`field-${field}`} role="alert">
      {errors[field]}
    </span>
  ) : null;
}

export function PackageForm({
  role,
  packageId,
}: {
  role: "ADMIN" | "MANAGER";
  packageId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [discardOpen, setDiscardOpen] = useState(false);
  const [form, setForm] = useState<PackageFormValues>(blankForm);
  const [menuItems, setMenuItems] = useState<MenuItemDraft[]>([]);
  const [categories, setCategories] = useState<PackageCategory[]>([]);
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isReady, setIsReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [isDirty, setIsDirty] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const roleAllowed = session?.user.role === role;
  const root = packageRoot(role);
  const packageApiPath = `/${role === "ADMIN" ? "admin" : "manager"}/packages`;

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
    let active = true;
    const categoriesPath =
      role === "ADMIN"
        ? "/admin/categories?status=active&page=1&pageSize=50"
        : "/categories";
    const categoryRequest = dashboardApiJson<
      PageResult<PackageCategory> | PackageCategory[]
    >(categoriesPath, { signal: controller.signal }).then((result) =>
      Array.isArray(result) ? result : result.items,
    );
    const managerRequest =
      role === "ADMIN" && !packageId
        ? dashboardApiJson<PageResult<ManagerOption>>(
            "/admin/users?role=MANAGER&status=active&page=1&pageSize=50",
            { signal: controller.signal },
          ).then((result) => result.items)
        : Promise.resolve([]);
    const packageRequest = packageId
      ? dashboardApiJson<PackageRecord>(
          `${packageApiPath}/${encodeURIComponent(packageId)}`,
          { signal: controller.signal },
        )
      : Promise.resolve(undefined);

    void Promise.all([categoryRequest, managerRequest, packageRequest])
      .then(([categoryItems, managerItems, item]) => {
        if (!active) return;
        setCategories(categoryItems);
        setManagers(managerItems);
        if (item) {
          setForm({
            name: item.name,
            description: item.description,
            image: item.image ?? "",
            gallery: item.gallery ?? [],
            categoryId: categoryIdFor(item),
            managerId: item.managerId,
            pricePerPerson: String(item.pricePerPerson),
            minimumGuests: String(item.minimumGuests),
            additionalInfo: item.additionalInfo ?? "",
            isAvailable: item.isAvailable,
            isVisible: item.isVisible,
            isFeatured: item.isFeatured,
          });
          setMenuItems(
            (item.menuItems ?? []).map((menuItem) => ({
              name: menuItem.name,
              description: menuItem.description ?? "",
              image: menuItem.image ?? "",
              foodCategory: menuItem.foodCategory,
            })),
          );
        }
        setIsReady(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error ? error.message : "Package information could not be loaded.";
        if (
          packageId &&
          (message.toLowerCase().includes("package not found") ||
            message.toLowerCase().includes("invalid package id"))
        ) {
          setNotFound(true);
        } else {
          setErrorMessage(message);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadAttempt, packageApiPath, packageId, role, roleAllowed, status]);

  function updateForm(patch: Partial<PackageFormValues>) {
    setIsDirty(true);
    setForm((current) => ({ ...current, ...patch }));
  }

  function updateMenuItem(index: number, patch: Partial<MenuItemDraft>) {
    setIsDirty(true);
    setMenuItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  }

  function validate(): FormErrors {
    const errors: FormErrors = {};
    if (form.name.trim().length < 2) errors.name = "Enter a package name with at least 2 characters.";
    if (form.description.trim().length < 10) errors.description = "Enter a description with at least 10 characters.";
    if (!form.categoryId) errors.categoryId = "Choose a package category.";
    if (!Number.isFinite(Number(form.pricePerPerson)) || Number(form.pricePerPerson) < 1) {
      errors.pricePerPerson = "Enter a price of at least BDT 1.";
    }
    const minimumGuests = Number(form.minimumGuests);
    if (!Number.isInteger(minimumGuests) || minimumGuests < 1 || minimumGuests > 5000) {
      errors.minimumGuests = "Enter a minimum guest count from 1 to 5,000.";
    }
    if (role === "ADMIN" && !packageId && !form.managerId) {
      errors.managerId = "Choose the manager assigned to this package.";
    }
    menuItems.forEach((item, index) => {
      if (!item.name.trim()) errors[`menuItems.${index}.name`] = "Enter a dish name.";
      if (!isValidRemoteImageUrl(item.image)) {
        errors[`menuItems.${index}.image`] = "Replace or clear this image; it must use a valid HTTP(S) URL.";
      }
    });
    return errors;
  }

  async function submitPackage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setErrorMessage("Review the highlighted fields before saving.");
      return;
    }
    setIsSaving(true);
    setErrorMessage("");
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        image: form.image.trim(),
        gallery: form.gallery.map((image) => image.trim()).filter(Boolean),
        categoryId: form.categoryId,
        pricePerPerson: Number(form.pricePerPerson),
        minimumGuests: Number(form.minimumGuests),
        menuItems: menuItems.map((item) => ({
          name: item.name.trim(),
          description: item.description.trim(),
          image: item.image.trim(),
          foodCategory: item.foodCategory,
        })),
        additionalInfo: form.additionalInfo.trim(),
        isAvailable: form.isAvailable,
        isVisible: form.isVisible,
        ...(role === "ADMIN" ? { isFeatured: form.isFeatured } : {}),
        ...(!packageId && role === "ADMIN" ? { managerId: form.managerId } : {}),
      };
      const response = await authenticatedApiFetch(
        `${packageApiPath}${packageId ? `/${encodeURIComponent(packageId)}` : ""}`,
        {
          method: packageId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (!result.success) throw new Error(result.message ?? "Package could not be saved.");
      setIsDirty(false);
      toast.success(packageId ? "Package updated." : "Package created.");
      router.push(root);
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Package could not be saved.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  function cancelEdit() {
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    router.push(root);
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !roleAllowed) {
    return <AuthSessionLoading message="Checking package-management access..." />;
  }

  if (isLoading) {
    return (
      <main className="booking-page">
        <div className="booking-page__inner">
          <p aria-live="polite" className="notice" role="status">Loading package details...</p>
        </div>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="booking-page">
        <div className="booking-page__inner">
          <p className="notice">Package not found or is no longer available for editing.</p>
          <Link className="button button--small" href={root}>Back to packages</Link>
        </div>
      </main>
    );
  }

  if (!isReady) {
    return (
      <main className="booking-page">
        <div className="booking-page__inner">
          {errorMessage ? (
            <p className="notice notice--error" role="alert">{errorMessage}</p>
          ) : null}
          <div className="package-form__recovery-actions">
            <button
              className="button button--small"
              onClick={() => {
                setErrorMessage("");
                setIsLoading(true);
                setLoadAttempt((attempt) => attempt + 1);
              }}
              type="button"
            >
              Retry loading package data
            </button>
            <button className="button button--quiet button--small" onClick={cancelEdit} type="button">
              Back to packages
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="booking-page">
      <div className="booking-page__inner">
        <button className="back-link package-form__back" onClick={cancelEdit} type="button">
          <ArrowLeft aria-hidden="true" size={16} /> Back to packages
        </button>
        <header className="package-form-heading">
          <span className="eyebrow">{role === "ADMIN" ? "Administrator workspace" : "Manager workspace"}</span>
          <h2>{packageId ? "Edit package" : "Create package"}</h2>
          <p>Manage package details, images, pricing, and included dishes.</p>
        </header>
        {errorMessage ? <p className="notice notice--error" role="alert">{errorMessage}</p> : null}
        <form className="package-form" onSubmit={(event) => void submitPackage(event)} noValidate>
          <section className="management-panel">
            <h3>Basic information</h3>
            <div className="management-form">
              <label>
                Package name
                <input
                  aria-describedby={fieldErrors.name ? "field-name" : undefined}
                  aria-invalid={Boolean(fieldErrors.name)}
                  maxLength={120}
                  minLength={2}
                  onChange={(event) => {
                    updateForm({ name: event.target.value });
                    setFieldErrors((current) => ({ ...current, name: "" }));
                  }}
                  required
                  value={form.name}
                />
                {fieldError(fieldErrors, "name")}
              </label>
              <label>
                Category
                <select
                  aria-describedby={fieldErrors.categoryId ? "field-categoryId" : undefined}
                  aria-invalid={Boolean(fieldErrors.categoryId)}
                  onChange={(event) => {
                    updateForm({ categoryId: event.target.value });
                    setFieldErrors((current) => ({ ...current, categoryId: "" }));
                  }}
                  required
                  value={form.categoryId}
                >
                  <option value="">Choose category</option>
                  {categories.map((category) => (
                    <option key={category._id} value={category._id}>{category.name}</option>
                  ))}
                </select>
                {fieldError(fieldErrors, "categoryId")}
              </label>
              <label className="management-form__wide">
                Description
                <textarea
                  aria-describedby={fieldErrors.description ? "field-description" : undefined}
                  aria-invalid={Boolean(fieldErrors.description)}
                  maxLength={3000}
                  minLength={10}
                  onChange={(event) => {
                    updateForm({ description: event.target.value });
                    setFieldErrors((current) => ({ ...current, description: "" }));
                  }}
                  required
                  rows={4}
                  value={form.description}
                />
                {fieldError(fieldErrors, "description")}
              </label>
              {role === "ADMIN" && !packageId ? (
                <label className="management-form__wide">
                  Assigned manager
                  <select
                    aria-describedby={fieldErrors.managerId ? "field-managerId" : undefined}
                    aria-invalid={Boolean(fieldErrors.managerId)}
                    onChange={(event) => {
                      updateForm({ managerId: event.target.value });
                      setFieldErrors((current) => ({ ...current, managerId: "" }));
                    }}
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
                  {fieldError(fieldErrors, "managerId")}
                </label>
              ) : null}
            </div>
          </section>

          <section className="management-panel">
            <h3>Pricing and details</h3>
            <div className="management-form">
              <label>
                Price per person (BDT)
                <input
                  aria-describedby={fieldErrors.pricePerPerson ? "field-pricePerPerson" : undefined}
                  aria-invalid={Boolean(fieldErrors.pricePerPerson)}
                  max="10000000"
                  min="1"
                  onChange={(event) => {
                    updateForm({ pricePerPerson: event.target.value });
                    setFieldErrors((current) => ({ ...current, pricePerPerson: "" }));
                  }}
                  required
                  step="0.01"
                  type="number"
                  value={form.pricePerPerson}
                />
                {fieldError(fieldErrors, "pricePerPerson")}
              </label>
              <label>
                Minimum guests
                <input
                  aria-describedby={fieldErrors.minimumGuests ? "field-minimumGuests" : undefined}
                  aria-invalid={Boolean(fieldErrors.minimumGuests)}
                  max="5000"
                  min="1"
                  onChange={(event) => {
                    updateForm({ minimumGuests: event.target.value });
                    setFieldErrors((current) => ({ ...current, minimumGuests: "" }));
                  }}
                  required
                  type="number"
                  value={form.minimumGuests}
                />
                {fieldError(fieldErrors, "minimumGuests")}
              </label>
              <label className="management-form__wide">
                Additional information
                <textarea
                  maxLength={2000}
                  onChange={(event) => updateForm({ additionalInfo: event.target.value })}
                  rows={3}
                  value={form.additionalInfo}
                />
              </label>
            </div>
          </section>

          <section className="management-panel">
            <h3>Package images</h3>
            <div className="package-image-fields">
              <div>
                <span className="management-field-label">Main package image</span>
                <ImageUploadField
                  key={form.image}
                  onChange={(image) => updateForm({ image })}
                  packageId={packageId}
                  resourceType="package"
                  value={form.image}
                />
                {form.image ? (
                  <button
                    className="text-button package-form__clear"
                    onClick={() => updateForm({ image: "" })}
                    type="button"
                  >
                    Clear package image
                  </button>
                ) : null}
              </div>
              <fieldset className="package-gallery-editor">
                <legend>Gallery images</legend>
                {form.gallery.map((image, index) => (
                  <div className="package-gallery-editor__item" key={`gallery-${index}`}>
                    <ImageUploadField
                      key={`gallery-${index}-${image}`}
                      onChange={(url) =>
                        {
                          setIsDirty(true);
                          setForm((current) => ({
                            ...current,
                            gallery: current.gallery.map((entry, entryIndex) =>
                              entryIndex === index ? url : entry,
                            ),
                          }));
                        }
                      }
                      packageId={packageId}
                      resourceType="package"
                      value={image}
                    />
                    <button
                      aria-label={`Remove gallery image ${index + 1}`}
                      className="icon-button"
                      onClick={() =>
                        updateForm({
                          gallery: form.gallery.filter((_entry, entryIndex) => entryIndex !== index),
                        })
                      }
                      type="button"
                    >
                      <Trash2 aria-hidden="true" size={15} />
                    </button>
                  </div>
                ))}
                <button
                  className="button button--quiet button--small"
                  disabled={form.gallery.length >= 12}
                  onClick={() => updateForm({ gallery: [...form.gallery, ""] })}
                  type="button"
                >
                  <Plus aria-hidden="true" size={15} /> Add gallery image
                </button>
              </fieldset>
            </div>
          </section>

          <section className="management-panel">
            <h3>Menu items and dishes</h3>
            <p className="package-form__section-help">Add the dishes included in this package. Dish images are optional.</p>
            <div className="package-dish-editor">
              {menuItems.length === 0 ? (
                <p className="package-form__empty">No dishes added yet.</p>
              ) : null}
              {menuItems.map((item, index) => (
                <fieldset className="package-dish-card" key={`dish-${index}`}>
                  <legend>Dish {index + 1}</legend>
                  <button
                    aria-label={`Remove dish ${item.name || index + 1}`}
                    className="icon-button package-dish-card__remove"
                    onClick={() => {
                      setIsDirty(true);
                      setMenuItems((current) => current.filter((_entry, itemIndex) => itemIndex !== index));
                    }}
                    type="button"
                  >
                    <Trash2 aria-hidden="true" size={15} />
                  </button>
                  <div className="management-form">
                    <label>
                      Dish name
                      <input
                        aria-describedby={fieldErrors[`menuItems.${index}.name`] ? `field-menuItems.${index}.name` : undefined}
                        aria-invalid={Boolean(fieldErrors[`menuItems.${index}.name`])}
                        maxLength={120}
                        onChange={(event) => {
                          updateMenuItem(index, { name: event.target.value });
                          setFieldErrors((current) => ({
                            ...current,
                            [`menuItems.${index}.name`]: "",
                          }));
                        }}
                        required
                        value={item.name}
                      />
                      {fieldError(fieldErrors, `menuItems.${index}.name`)}
                    </label>
                    <label>
                      Food category
                      <select
                        onChange={(event) =>
                          updateMenuItem(index, {
                            foodCategory: event.target.value as FoodCategory,
                          })
                        }
                        value={item.foodCategory}
                      >
                        {foodCategories.map((foodCategory) => (
                          <option key={foodCategory} value={foodCategory}>{foodCategory}</option>
                        ))}
                      </select>
                    </label>
                    <label className="management-form__wide">
                      Dish description
                      <textarea
                        maxLength={500}
                        onChange={(event) => updateMenuItem(index, { description: event.target.value })}
                        rows={2}
                        value={item.description}
                      />
                    </label>
                    <div className="management-form__wide">
                      <span className="management-field-label">Dish image</span>
                      <ImageUploadField
                        key={`dish-${index}-${item.image}`}
                        onChange={(image) => {
                          updateMenuItem(index, { image });
                          setFieldErrors((current) => ({
                            ...current,
                            [`menuItems.${index}.image`]: "",
                          }));
                        }}
                        packageId={packageId}
                        resourceType="package"
                        value={item.image}
                      />
                      {fieldError(fieldErrors, `menuItems.${index}.image`)}
                      {item.image ? (
                        <button
                          className="text-button package-form__clear"
                          onClick={() => {
                            updateMenuItem(index, { image: "" });
                            setFieldErrors((current) => ({
                              ...current,
                              [`menuItems.${index}.image`]: "",
                            }));
                          }}
                          type="button"
                        >
                          Clear dish image
                        </button>
                      ) : null}
                    </div>
                  </div>
                </fieldset>
              ))}
              <button
                className="button button--quiet button--small"
                disabled={menuItems.length >= 50}
                onClick={() => {
                  setIsDirty(true);
                  setMenuItems((current) => [
                    ...current,
                    { name: "", description: "", image: "", foodCategory: "Other" },
                  ]);
                }}
                type="button"
              >
                <Plus aria-hidden="true" size={15} /> Add dish
              </button>
            </div>
          </section>

          <section className="management-panel">
            <h3>Publishing</h3>
            <div className="management-checkboxes">
              <label>
                <input
                  checked={form.isAvailable}
                  onChange={(event) => updateForm({ isAvailable: event.target.checked })}
                  type="checkbox"
                />
                Available for booking
              </label>
              <label>
                <input
                  checked={form.isVisible}
                  onChange={(event) => updateForm({ isVisible: event.target.checked })}
                  type="checkbox"
                />
                Visible in catalog
              </label>
              {role === "ADMIN" ? (
                <label>
                  <input
                    checked={form.isFeatured}
                    onChange={(event) => updateForm({ isFeatured: event.target.checked })}
                    type="checkbox"
                  />
                  Featured
                </label>
              ) : null}
            </div>
          </section>

          <div className="package-form__actions">
            <button className="button" disabled={isSaving || isLoading} type="submit">
              {isSaving ? "Saving package..." : packageId ? "Save changes" : "Create package"}
            </button>
            <button
              className="button button--quiet"
              disabled={isSaving}
              onClick={cancelEdit}
              type="button"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
      <ConfirmDialog
        busy={isSaving}
        confirmLabel="Discard changes"
        description={<p>Any unsaved package edits, menu items, or images will be lost.</p>}
        destructive
        onClose={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          setIsDirty(false);
          router.push(root);
        }}
        open={discardOpen}
        title="Discard your unsaved changes?"
      />
    </main>
  );
}
