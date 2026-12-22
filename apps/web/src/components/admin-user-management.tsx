"use client";

import { ArrowLeft, ArrowRight, Eye, Search, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast-provider";
import { dashboardApiJson } from "@/lib/dashboard";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { formatBookingDate } from "@/lib/bookings";
import { formatPrice } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

type UserRole = "CUSTOMER" | "MANAGER" | "ADMIN";
type UserScope = "all" | "MANAGER" | "CUSTOMER";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  phone?: string;
  address?: string;
  role: UserRole;
  banned: boolean;
  banExpires: string | null;
  createdAt: string | null;
}

type PendingUserChange =
  | { kind: "role"; user: AdminUser; role: UserRole }
  | { kind: "status"; user: AdminUser; active: boolean };

const managerFormSchema = z.object({
  name: z.string().trim().min(2, "Manager name must be at least 2 characters").max(100),
  email: z.string().trim().email("Enter a valid manager email address").max(254),
  phone: z
    .string()
    .trim()
    .min(7, "Enter a valid contact phone number")
    .max(25, "Contact phone must be at most 25 characters")
    .regex(/^[+0-9().\-\s]+$/, "Enter a valid contact phone number"),
  address: z
    .string()
    .trim()
    .min(5, "Enter the manager's contact address")
    .max(250, "Contact address must be at most 250 characters"),
  password: z
    .string()
    .min(12, "Temporary password must be at least 12 characters")
    .max(128, "Temporary password must be at most 128 characters")
    .regex(/[a-z]/, "Password needs a lowercase letter")
    .regex(/[A-Z]/, "Password needs an uppercase letter")
    .regex(/[0-9]/, "Password needs a number")
    .regex(/[^A-Za-z0-9]/, "Password needs a symbol"),
});

interface UserList {
  items: AdminUser[];
  pagination: { page: number; totalPages: number; total: number };
}

interface ManagedPackageSummary {
  _id: string;
  name: string;
  pricePerPerson: number;
  isAvailable?: boolean;
  isVisible?: boolean;
}

interface ManagedBookingSummary {
  _id: string;
  bookingReference: string;
  event?: { title: string; startsAt: string };
  customerContact?: { name?: string };
  status: string;
  totalAmount: number;
}

interface ManagerResources {
  loading: boolean;
  error: string;
  packages: ManagedPackageSummary[];
  packageTotal: number;
  bookings: ManagedBookingSummary[];
  bookingTotal: number;
}

const scopeCopy: Record<
  UserScope,
  { eyebrow: string; heading: string; description: string; empty: string }
> = {
  all: {
    eyebrow: "Administrator workspace",
    heading: "User management",
    description:
      "Review all Feastora accounts, change roles, and manage account access.",
    empty: "No user accounts match these filters.",
  },
  MANAGER: {
    eyebrow: "Administrator workspace",
    heading: "Catering managers",
    description:
      "Add or authorize catering managers, activate or deactivate accounts, and review their packages and bookings.",
    empty: "No manager accounts match these filters.",
  },
  CUSTOMER: {
    eyebrow: "Administrator workspace",
    heading: "Customers",
    description:
      "Search customer accounts by name or email, review details, and change a customer role to manager or administrator when authorized.",
    empty: "No customer accounts match these filters.",
  },
};

function roleLabel(role: UserRole): string {
  if (role === "ADMIN") return "Administrator";
  if (role === "MANAGER") return "Manager";
  return "Customer";
}

function formatAccountDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(date);
}

function isCurrentlyDisabled(user: AdminUser): boolean {
  return user.banned && (!user.banExpires || new Date(user.banExpires) > new Date());
}

export function AdminUserManagement({
  scope = "all",
}: {
  scope?: UserScope;
}) {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const copy = scopeCopy[scope];
  const [pendingChange, setPendingChange] = useState<PendingUserChange | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [managerResources, setManagerResources] =
    useState<ManagerResources | null>(null);
  const [roleFilter, setRoleFilter] = useState(scope === "all" ? "" : scope);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [changingId, setChangingId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [managerForm, setManagerForm] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    password: "",
  });
  const [addError, setAddError] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const lockedRole = scope === "all" ? roleFilter : scope;
  const loadKey = JSON.stringify({
    page,
    refreshKey,
    role: lockedRole,
    search,
    statusFilter,
  });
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
    });
    if (search) params.set("search", search);
    if (lockedRole) params.set("role", lockedRole);
    if (statusFilter) params.set("status", statusFilter);
    dashboardApiJson<UserList>(`/admin/users?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!active) return;
        setUsers(result.items);
        setPageCount(result.pagination.totalPages);
        setTotal(result.pagination.total);
        setErrorMessage("");
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error ? error.message : "Users could not be loaded.",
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
    loadKey,
    lockedRole,
    page,
    refreshKey,
    search,
    session,
    status,
    statusFilter,
  ]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function loadManagerResources(managerId: string) {
    setManagerResources({
      loading: true,
      error: "",
      packages: [],
      packageTotal: 0,
      bookings: [],
      bookingTotal: 0,
    });
    try {
      const [packages, bookings] = await Promise.all([
        dashboardApiJson<{
          items: ManagedPackageSummary[];
          pagination: { total: number };
        }>(
          `/admin/packages?managerId=${encodeURIComponent(managerId)}&page=1&pageSize=50`,
        ),
        dashboardApiJson<{
          items: ManagedBookingSummary[];
          pagination: { total: number };
        }>(
          `/admin/bookings?managerId=${encodeURIComponent(managerId)}&page=1&pageSize=20&sort=createdDesc`,
        ),
      ]);
      setManagerResources({
        loading: false,
        error: "",
        packages: packages.items,
        packageTotal: packages.pagination.total,
        bookings: bookings.items,
        bookingTotal: bookings.pagination.total,
      });
    } catch (error) {
      setManagerResources({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "Manager packages and bookings could not be loaded.",
        packages: [],
        packageTotal: 0,
        bookings: [],
        bookingTotal: 0,
      });
    }
  }

  async function viewUser(userId: string) {
    setErrorMessage("");
    setManagerResources(null);
    try {
      const user = await dashboardApiJson<AdminUser>(
        `/admin/users/${encodeURIComponent(userId)}`,
      );
      setSelectedUser(user);
      if (user.role === "MANAGER") {
        void loadManagerResources(user.id);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "User details could not be loaded.",
      );
    }
  }

  function requestRoleChange(user: AdminUser, role: UserRole) {
    if (role === user.role) return;
    setPendingChange({ kind: "role", user, role });
  }

  async function applyRoleChange(user: AdminUser, role: UserRole) {
    setChangingId(user.id);
    setErrorMessage("");
    setNotice("");
    try {
      const response = await authenticatedApiFetch(
        `/admin/users/${encodeURIComponent(user.id)}/role`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role }),
        },
      );
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (!result.success) throw new Error(result.message ?? "Role update failed.");
      const successMessage = `Updated ${user.name || user.email} to ${roleLabel(role)}.`;
      setNotice(successMessage);
      toast.success(successMessage);
      setSelectedUser((current) =>
        current && current.id === user.id ? { ...current, role } : current,
      );
      setPendingChange(null);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Role update failed.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setChangingId("");
    }
  }

  function requestAccountStatusChange(user: AdminUser, active: boolean) {
    setPendingChange({ kind: "status", user, active });
  }

  async function applyAccountStatus(user: AdminUser, active: boolean) {
    setChangingId(user.id);
    setErrorMessage("");
    setNotice("");
    try {
      const response = await authenticatedApiFetch(
        `/admin/users/${encodeURIComponent(user.id)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active }),
        },
      );
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (!result.success) {
        throw new Error(result.message ?? "Account status update failed.");
      }
      const successMessage = `${user.name || user.email} is now ${active ? "active" : "disabled"}.`;
      setNotice(successMessage);
      toast.success(successMessage);
      setPendingChange(null);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Account status update failed.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setChangingId("");
    }
  }

  async function createManager(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddError("");
    const parsed = managerFormSchema.safeParse(managerForm);
    if (!parsed.success) {
      const message =
        parsed.error.issues[0]?.message ?? "Check the manager account details.";
      setAddError(message);
      toast.error(message);
      return;
    }
    setIsAdding(true);
    try {
      const response = await authenticatedApiFetch("/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
      };
      if (result.success !== true) {
        throw new Error(result.message ?? "Manager account could not be created.");
      }
      const successMessage = `${parsed.data.name} was added as an authorized manager.`;
      setNotice(successMessage);
      toast.success(successMessage);
      setManagerForm({ name: "", email: "", phone: "", address: "", password: "" });
      setAddOpen(false);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Manager account could not be created.";
      setAddError(message);
      toast.error(message);
    } finally {
      setIsAdding(false);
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
            <span className="eyebrow">{copy.eyebrow}</span>
            <h1>{copy.heading}</h1>
            <p>{copy.description}</p>
          </div>
          <div className="management-heading-actions">
            {scope === "MANAGER" ? (
              <button
                className="button button--small"
                onClick={() => {
                  setAddError("");
                  setAddOpen(true);
                }}
                type="button"
              >
                <UserPlus aria-hidden="true" size={15} /> Add manager
              </button>
            ) : null}
            <span className="management-total">
              {total.toLocaleString("en-US")}{" "}
              {total === 1 ? "account" : "accounts"}
            </span>
          </div>
        </div>
        <form
          className={`management-filters${scope === "all" ? "" : " management-filters--compact"}`}
          onSubmit={(event) => void applyFilters(event)}
        >
          <label>
            Search {scope === "CUSTOMER" ? "customers" : "accounts"}
            <span className="filter-search">
              <Search aria-hidden="true" size={15} />
              <input
                maxLength={100}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Name or email"
                value={searchInput}
              />
            </span>
          </label>
          {scope === "all" ? (
            <label>
              Role
              <select
                onChange={(event) => {
                  setPage(1);
                  setRoleFilter(event.target.value);
                }}
                value={roleFilter}
              >
                <option value="">All roles</option>
                <option value="CUSTOMER">Customer</option>
                <option value="MANAGER">Manager</option>
                <option value="ADMIN">Administrator</option>
              </select>
            </label>
          ) : null}
          <label>
            Account status
            <select
              onChange={(event) => {
                setPage(1);
                setStatusFilter(event.target.value);
              }}
              value={statusFilter}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="banned">Disabled</option>
            </select>
          </label>
          <button className="button button--small" type="submit">
            Apply filters
          </button>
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
        {notice ? (
          <p className="notice management-success" role="status">
            {notice}
          </p>
        ) : null}
        {isLoading ? (
          <p className="notice" role="status">
            Loading accounts...
          </p>
        ) : users.length === 0 ? (
          <p className="notice">{copy.empty}</p>
        ) : (
          <div className="dashboard-table-wrap management-table-wrap">
            <table className="dashboard-table management-table">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Joined</th>
                  <th scope="col">Manage</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.id === session.user.id;
                  return (
                    <tr key={user.id}>
                      <td>
                        <strong>{user.name || "Unnamed account"}</strong>
                        <small>{user.email}</small>
                        {!user.emailVerified ? (
                          <small className="management-muted">
                            Email not verified
                          </small>
                        ) : null}
                      </td>
                      <td>{roleLabel(user.role)}</td>
                      <td>{isCurrentlyDisabled(user) ? "Disabled" : "Active"}</td>
                      <td>{formatAccountDate(user.createdAt)}</td>
                      <td>
                        <div className="management-actions">
                          <button
                            aria-label={`View details for ${user.name || user.email}`}
                            className="icon-button"
                            onClick={() => void viewUser(user.id)}
                            title="View details"
                            type="button"
                          >
                            <Eye aria-hidden="true" size={15} />
                          </button>
                          {scope !== "MANAGER" ? (
                            <>
                              <label
                                className="sr-only"
                                htmlFor={`role-${user.id}`}
                              >
                                Change role for {user.name || user.email}
                              </label>
                              <select
                                disabled={changingId === user.id || isSelf}
                                id={`role-${user.id}`}
                                onChange={(event) =>
                                  requestRoleChange(
                                    user,
                                    event.target.value as UserRole,
                                  )
                                }
                                title={
                                  isSelf
                                    ? "Administrators cannot change their own role"
                                    : undefined
                                }
                                value={user.role}
                              >
                                <option value="CUSTOMER">Customer</option>
                                <option value="MANAGER">Manager</option>
                                <option value="ADMIN">Administrator</option>
                              </select>
                            </>
                          ) : null}
                          <button
                            className="text-button"
                            disabled={changingId === user.id || isSelf}
                            onClick={() =>
                              requestAccountStatusChange(
                                user,
                                isCurrentlyDisabled(user),
                              )
                            }
                            title={
                              isSelf
                                ? "Administrators cannot disable their own account"
                                : undefined
                            }
                            type="button"
                          >
                            {isCurrentlyDisabled(user) ? "Activate" : "Deactivate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pageCount > 1 ? (
          <nav className="booking-pagination" aria-label="Account pages">
            <button
              className="button button--quiet button--small"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((value) => value - 1)}
              type="button"
            >
              <ArrowLeft aria-hidden="true" size={15} /> Previous
            </button>
            <span>
              Page {page} of {pageCount}
            </span>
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
      </div>

      {addOpen ? (
        <div className="management-dialog-backdrop">
          <section
            aria-labelledby="add-manager-title"
            aria-modal="true"
            className="management-dialog"
            role="dialog"
          >
            <button
              aria-label="Close add manager dialog"
              className="management-dialog__close"
              onClick={() => setAddOpen(false)}
              type="button"
            >
              <X aria-hidden="true" size={17} />
            </button>
            <span className="eyebrow">Authorized partner account</span>
            <h2 id="add-manager-title">Add catering manager</h2>
            <p className="management-dialog__hint">
              New accounts always start as customers during public signup. Use
              this form to create an already-authorized manager account with a
              temporary password the manager can change after signing in.
            </p>
            <form className="management-form management-dialog__form" onSubmit={(event) => void createManager(event)}>
              <label>
                Full name
                <input
                  autoComplete="name"
                  maxLength={100}
                  onChange={(event) =>
                    setManagerForm((form) => ({
                      ...form,
                      name: event.target.value,
                    }))
                  }
                  required
                  value={managerForm.name}
                />
              </label>
              <label>
                Email address
                <input
                  autoComplete="email"
                  maxLength={254}
                  onChange={(event) =>
                    setManagerForm((form) => ({
                      ...form,
                      email: event.target.value,
                    }))
                  }
                  required
                  type="email"
                  value={managerForm.email}
                />
              </label>
              <label>
                Contact phone
                <input
                  autoComplete="tel"
                  maxLength={25}
                  minLength={7}
                  onChange={(event) =>
                    setManagerForm((form) => ({
                      ...form,
                      phone: event.target.value,
                    }))
                  }
                  pattern="[+0-9().\s-]+"
                  required
                  type="tel"
                  value={managerForm.phone}
                />
              </label>
              <label>
                Contact address
                <input
                  autoComplete="street-address"
                  maxLength={250}
                  minLength={5}
                  onChange={(event) =>
                    setManagerForm((form) => ({
                      ...form,
                      address: event.target.value,
                    }))
                  }
                  required
                  value={managerForm.address}
                />
              </label>
              <label className="management-form__wide">
                Temporary password
                <input
                  autoComplete="new-password"
                  maxLength={128}
                  minLength={12}
                  onChange={(event) =>
                    setManagerForm((form) => ({
                      ...form,
                      password: event.target.value,
                    }))
                  }
                  required
                  type="password"
                  value={managerForm.password}
                />
                <small className="management-muted">
                  At least 12 characters with uppercase, lowercase, number, and
                  symbol.
                </small>
              </label>
              {addError ? (
                <p className="notice notice--error management-form__wide" role="alert">
                  {addError}
                </p>
              ) : null}
              <div className="management-form__actions">
                <button
                  className="button button--small"
                  disabled={isAdding}
                  type="submit"
                >
                  {isAdding ? "Creating manager..." : "Create manager account"}
                </button>
                <button
                  className="button button--quiet button--small"
                  disabled={isAdding}
                  onClick={() => setAddOpen(false)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {selectedUser ? (
        <div className="management-dialog-backdrop">
          <section
            aria-labelledby="user-detail-title"
            aria-modal="true"
            className="management-dialog management-dialog--wide"
            role="dialog"
          >
            <button
              aria-label="Close user details"
              className="management-dialog__close"
              onClick={() => setSelectedUser(null)}
              type="button"
            >
              <X aria-hidden="true" size={17} />
            </button>
            <span className="eyebrow">Account details</span>
            <h2 id="user-detail-title">
              {selectedUser.name || "Unnamed account"}
            </h2>
            <dl className="booking-facts">
              <div>
                <dt>Email</dt>
                <dd>{selectedUser.email}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>{roleLabel(selectedUser.role)}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{selectedUser.phone || "Not provided"}</dd>
              </div>
              <div>
                <dt>Address</dt>
                <dd>{selectedUser.address || "Not provided"}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{isCurrentlyDisabled(selectedUser) ? "Disabled" : "Active"}</dd>
              </div>
              <div>
                <dt>Email verified</dt>
                <dd>{selectedUser.emailVerified ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>Account created</dt>
                <dd>{formatAccountDate(selectedUser.createdAt)}</dd>
              </div>
            </dl>

            {selectedUser.role === "MANAGER" ? (
              <section className="management-resources" aria-label="Manager packages and bookings">
                <div className="management-resources__heading">
                  <h3>Packages and bookings</h3>
                  {managerResources?.loading ? (
                    <span role="status">Loading...</span>
                  ) : null}
                </div>
                {managerResources?.error ? (
                  <p className="notice notice--error" role="alert">
                    {managerResources.error}
                  </p>
                ) : null}
                {managerResources && !managerResources.loading ? (
                  <div className="management-resources__grid">
                    <div>
                      <h4>
                        Packages{" "}
                        <span>
                          ({managerResources.packageTotal} total)
                        </span>
                      </h4>
                      {managerResources.packages.length === 0 ? (
                        <p className="management-muted">
                          This manager has no active or archived packages listed.
                        </p>
                      ) : (
                        <ul>
                          {managerResources.packages.slice(0, 6).map((item) => (
                            <li key={item._id}>
                              <Link
                                href={`/dashboard/admin/packages/${encodeURIComponent(item._id)}/edit`}
                              >
                                {item.name}
                              </Link>
                              <small>
                                {formatPrice(item.pricePerPerson)} per person ·{" "}
                                {item.isAvailable && item.isVisible
                                  ? "Visible"
                                  : "Hidden or unavailable"}
                              </small>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Link
                        className="management-resources__link"
                        href="/dashboard/admin/packages"
                      >
                        Open all packages
                      </Link>
                    </div>
                    <div>
                      <h4>
                        Bookings{" "}
                        <span>({managerResources.bookingTotal} total)</span>
                      </h4>
                      {managerResources.bookings.length === 0 ? (
                        <p className="management-muted">
                          No bookings are assigned to this manager yet.
                        </p>
                      ) : (
                        <ul>
                          {managerResources.bookings.slice(0, 6).map((item) => (
                            <li key={item._id}>
                              <Link
                                href={`/dashboard/admin/bookings/${encodeURIComponent(item._id)}`}
                              >
                                {item.bookingReference}
                              </Link>
                              <small>
                                {item.event?.title ?? "Event"}
                                {item.event?.startsAt
                                  ? ` · ${formatBookingDate(item.event.startsAt)}`
                                  : ""}
                                {" · "}
                                {item.status}
                                {" · "}
                                {formatPrice(item.totalAmount)}
                              </small>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Link
                        className="management-resources__link"
                        href="/dashboard/admin/bookings"
                      >
                        Open all bookings
                      </Link>
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
          </section>
        </div>
      ) : null}

      <ConfirmDialog
        busy={Boolean(pendingChange && changingId === pendingChange.user.id)}
        confirmLabel={
          pendingChange?.kind === "role"
            ? `Change to ${roleLabel(pendingChange.role)}`
            : pendingChange?.active
              ? "Enable account"
              : "Disable account"
        }
        description={
          pendingChange?.kind === "role" ? (
            <p>
              Change {pendingChange.user.name || pendingChange.user.email} from{" "}
              {roleLabel(pendingChange.user.role)} to{" "}
              {roleLabel(pendingChange.role)}? Their dashboard access and permissions
              will change immediately.
            </p>
          ) : pendingChange?.kind === "status" ? (
            <p>
              {pendingChange.active ? "Enable" : "Disable"}{" "}
              {pendingChange.user.name || pendingChange.user.email}?{" "}
              {pendingChange.active
                ? "They will be able to sign in again."
                : "They will be signed out and unable to sign in until re-enabled."}
            </p>
          ) : undefined
        }
        destructive={pendingChange?.kind === "status" && !pendingChange.active}
        onClose={() => {
          if (!changingId) setPendingChange(null);
        }}
        onConfirm={() => {
          if (!pendingChange) return;
          if (pendingChange.kind === "role") {
            void applyRoleChange(pendingChange.user, pendingChange.role);
          } else {
            void applyAccountStatus(pendingChange.user, pendingChange.active);
          }
        }}
        open={Boolean(pendingChange)}
        title={
          pendingChange?.kind === "role"
            ? "Change this account role?"
            : pendingChange?.active
              ? "Enable this account?"
              : "Disable this account?"
        }
      />
    </main>
  );
}
