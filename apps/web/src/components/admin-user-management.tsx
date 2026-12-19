"use client";

import { ArrowLeft, ArrowRight, Eye, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { dashboardApiJson } from "@/lib/dashboard";
import { authenticatedApiFetch } from "@/lib/authenticated-api";
import { loginPathForReturnTo } from "@/lib/auth-redirect";
import { useAuthSession } from "@/lib/use-auth-session";

type UserRole = "CUSTOMER" | "MANAGER" | "ADMIN";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  banned: boolean;
  banExpires: string | null;
  createdAt: string | null;
}

interface UserList {
  items: AdminUser[];
  pagination: { page: number; totalPages: number; total: number };
}

function isCurrentlyDisabled(user: AdminUser): boolean {
  return user.banned && (!user.banExpires || new Date(user.banExpires) > new Date());
}

export function AdminUserManagement() {
  const router = useRouter();
  const { session, status, retry } = useAuthSession();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [roleFilter, setRoleFilter] = useState("");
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
  const loadKey = JSON.stringify({ page, refreshKey, roleFilter, search, statusFilter });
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
    if (roleFilter) params.set("role", roleFilter);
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
  }, [loadKey, page, refreshKey, roleFilter, search, session, status, statusFilter]);

  async function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function viewUser(userId: string) {
    setErrorMessage("");
    try {
      const user = await dashboardApiJson<AdminUser>(
        `/admin/users/${encodeURIComponent(userId)}`,
      );
      setSelectedUser(user);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "User details could not be loaded.",
      );
    }
  }

  async function updateRole(user: AdminUser, role: UserRole) {
    if (role === user.role) return;
    if (!window.confirm(`Change ${user.name || user.email} to ${role}?`)) return;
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
      setNotice(`Updated ${user.name || user.email} to ${role}.`);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Role update failed.",
      );
    } finally {
      setChangingId("");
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
            <h1>User management</h1>
          </div>
          <span className="management-total">{total.toLocaleString()} accounts</span>
        </div>
        <form className="management-filters" onSubmit={(event) => void applyFilters(event)}>
          <label>
            Search users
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
          <p className="notice management-success" role="status">{notice}</p>
        ) : null}
        {isLoading ? (
          <p className="notice" role="status">Loading users...</p>
        ) : users.length === 0 ? (
          <p className="notice">No user accounts match these filters.</p>
        ) : (
          <div className="dashboard-table-wrap management-table-wrap">
            <table className="dashboard-table management-table">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Joined</th>
                  <th scope="col">Manage</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.name || "Unnamed account"}</strong>
                      <small>{user.email}</small>
                      {!user.emailVerified ? (
                        <small className="management-muted">Email not verified</small>
                      ) : null}
                    </td>
                    <td>{user.role}</td>
                    <td>{isCurrentlyDisabled(user) ? "Disabled" : "Active"}</td>
                    <td>
                      {user.createdAt
                        ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
                            new Date(user.createdAt),
                          )
                        : "—"}
                    </td>
                    <td>
                      <div className="management-actions">
                        <button
                          aria-label={`View ${user.name || user.email}`}
                          className="icon-button"
                          onClick={() => void viewUser(user.id)}
                          type="button"
                        >
                          <Eye aria-hidden="true" size={15} />
                        </button>
                        <label className="sr-only" htmlFor={`role-${user.id}`}>
                          Change role for {user.name || user.email}
                        </label>
                        <select
                          disabled={changingId === user.id}
                          id={`role-${user.id}`}
                          onChange={(event) =>
                            void updateRole(user, event.target.value as UserRole)
                          }
                          value={user.role}
                        >
                          <option value="CUSTOMER">Customer</option>
                          <option value="MANAGER">Manager</option>
                          <option value="ADMIN">Administrator</option>
                        </select>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pageCount > 1 ? (
          <nav className="booking-pagination" aria-label="User pages">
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
      </div>

      {selectedUser ? (
        <div className="management-dialog-backdrop">
          <section
            aria-labelledby="user-detail-title"
            aria-modal="true"
            className="management-dialog"
            role="dialog"
          >
            <button
              aria-label="Close user details"
              className="management-dialog__close"
              onClick={() => setSelectedUser(null)}
              type="button"
            >
              ×
            </button>
            <span className="eyebrow">Account details</span>
            <h2 id="user-detail-title">{selectedUser.name || "Unnamed account"}</h2>
            <dl className="booking-facts">
              <div><dt>Email</dt><dd>{selectedUser.email}</dd></div>
              <div><dt>Role</dt><dd>{selectedUser.role}</dd></div>
              <div><dt>Status</dt><dd>{isCurrentlyDisabled(selectedUser) ? "Disabled" : "Active"}</dd></div>
              <div><dt>Email verified</dt><dd>{selectedUser.emailVerified ? "Yes" : "No"}</dd></div>
              <div><dt>Account created</dt><dd>{selectedUser.createdAt ?? "Not available"}</dd></div>
            </dl>
          </section>
        </div>
      ) : null}
    </main>
  );
}
