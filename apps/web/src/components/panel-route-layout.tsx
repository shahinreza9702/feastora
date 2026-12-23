"use client";

import {
  Activity,
  ArrowLeftToLine,
  ArrowRightToLine,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  Menu,
  Package,
  ReceiptText,
  Shield,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { AssistantWidget } from "@/components/assistant-widget";
import { NotificationCenter } from "@/components/notification-center";
import { authClient, type AppRole } from "@/lib/auth-client";
import { resolveDashboardGuardDecision } from "@/lib/auth-navigation";
import { imageBackground } from "@/lib/packages";
import { useAuthSession } from "@/lib/use-auth-session";

type PanelRole = AppRole;

const roleLabels: Record<PanelRole, string> = {
  CUSTOMER: "Customer",
  ADMIN: "Administrator",
  MANAGER: "Manager",
};

const labelBySegment: Record<string, string> = {
  dashboard: "Overview",
  admin: "Admin",
  manager: "Manager",
  managers: "Managers",
  customers: "Customers",
  events: "Events",
  transactions: "Transactions",
  users: "Users",
  categories: "Categories",
  packages: "Packages",
  bookings: "Bookings",
  payments: "Payments",
  profile: "Profile",
  "[id]": "Details",
};

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "CP";
}

function PanelSidebar({
  role,
  pathname,
  collapsed,
  mobileOpen,
  onNavigate,
}: {
  role: PanelRole;
  pathname: string;
  collapsed: boolean;
  mobileOpen: boolean;
  onNavigate: () => void;
}) {
  const groups =
    role === "ADMIN"
      ? [
          {
            label: "Overview",
            items: [
              { label: "Dashboard", href: "/dashboard/admin", icon: LayoutDashboard },
            ],
          },
          {
            label: "Management",
            items: [
              { label: "Managers", href: "/dashboard/admin/managers", icon: UserRound },
              { label: "Customers", href: "/dashboard/admin/customers", icon: Users },
              { label: "All users", href: "/dashboard/admin/users", icon: Shield },
              { label: "Categories", href: "/dashboard/admin/categories", icon: Shield },
              { label: "Packages", href: "/dashboard/admin/packages", icon: Package },
              { label: "Bookings", href: "/dashboard/admin/bookings", icon: CalendarDays },
            ],
          },
          {
            label: "Finance",
            items: [
              { label: "Transactions", href: "/dashboard/admin/transactions", icon: ReceiptText },
            ],
          },
        ]
      : role === "CUSTOMER"
        ? [
            {
              label: "Overview",
              items: [
                { label: "Dashboard", href: "/dashboard/customer", icon: LayoutDashboard },
              ],
            },
            {
              label: "Catering",
              items: [
                { label: "Explore packages", href: "/dashboard/customer/packages", icon: Package },
                { label: "My bookings", href: "/dashboard/customer/bookings", icon: CalendarDays },
              ],
            },
            {
              label: "Finance",
              items: [
                { label: "Payments", href: "/dashboard/customer/payments", icon: CreditCard },
              ],
            },
          ]
        : [
            {
              label: "Overview",
              items: [
                { label: "Dashboard", href: "/dashboard/manager", icon: LayoutDashboard },
              ],
            },
            {
              label: "Operations",
              items: [
                { label: "My packages", href: "/dashboard/manager/packages", icon: Package },
                { label: "Bookings", href: "/dashboard/manager/bookings", icon: CalendarDays },
                { label: "Events", href: "/dashboard/manager/events", icon: CalendarClock },
              ],
            },
            {
              label: "Finance",
              items: [
                { label: "Payments", href: "/dashboard/manager/payments", icon: CreditCard },
              ],
            },
          ];

  return (
    <aside
      className={`panel-sidebar${collapsed ? " panel-sidebar--collapsed" : ""}${mobileOpen ? " panel-sidebar--mobile-open" : ""}`}
    >
      <Link className="panel-brand" href="/" onClick={onNavigate}>
        <span className="panel-brand__mark">F</span>
        <span className="panel-brand__name">Feastora</span>
      </Link>
      <nav aria-label={`${roleLabels[role]} navigation`} className="panel-navigation">
        {groups.map((group) => (
          <section className="panel-navigation__group" key={group.label}>
            <h2>{group.label}</h2>
            {group.items.map(({ label, href, icon: Icon }) => {
              const active =
                pathname === href || (href !== `/dashboard/${role.toLowerCase()}` && pathname.startsWith(`${href}/`));
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={`panel-navigation__link${active ? " panel-navigation__link--active" : ""}`}
                  href={href}
                  key={href}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                >
                  <Icon aria-hidden="true" size={18} />
                  <span>{label}</span>
                </Link>
              );
            })}
          </section>
        ))}
        <section className="panel-navigation__group">
          <h2>Account</h2>
          <Link
            aria-current={pathname.endsWith("/profile") ? "page" : undefined}
            className={`panel-navigation__link${pathname.endsWith("/profile") ? " panel-navigation__link--active" : ""}`}
            href={`/dashboard/${role.toLowerCase()}/profile`}
            onClick={onNavigate}
            title={collapsed ? "Profile" : undefined}
          >
            <Activity aria-hidden="true" size={18} />
            <span>Profile</span>
          </Link>
        </section>
      </nav>
    </aside>
  );
}

function ManagementPanel({
  role,
  children,
}: {
  role: PanelRole;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { session } = useAuthSession();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);
  const breadcrumbSegments = useMemo(
    () => pathname.split("/").filter(Boolean),
    [pathname],
  );
  const pageTitle =
    labelBySegment[breadcrumbSegments[2] ?? "dashboard"] ??
    breadcrumbSegments[2] ??
    "Dashboard";

  async function signOut() {
    setSignOutError("");
    setIsSigningOut(true);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setSignOutError(error.message ?? "Sign out failed.");
        return;
      }
      router.replace("/");
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : "Sign out failed.",
      );
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <div className={`management-app${collapsed ? " management-app--collapsed" : ""}`}>
      {mobileOpen ? (
        <button
          aria-label="Close navigation menu"
          className="panel-backdrop"
          onClick={() => setMobileOpen(false)}
          type="button"
        />
      ) : null}
      <PanelSidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onNavigate={() => setMobileOpen(false)}
        pathname={pathname}
        role={role}
      />
      <div className="management-app__main">
        <header className="panel-topbar">
          <div className="panel-topbar__heading">
            <button
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
              className="panel-menu-button"
              onClick={() => setMobileOpen((open) => !open)}
              type="button"
            >
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <button
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="panel-collapse-button"
              onClick={() => setCollapsed((value) => !value)}
              type="button"
            >
              {collapsed ? <ArrowRightToLine size={17} /> : <ArrowLeftToLine size={17} />}
            </button>
            <div>
              <p className="panel-breadcrumb">
                <Link href={`/dashboard/${role.toLowerCase()}`}>Dashboard</Link>
                {breadcrumbSegments.length > 2 ? (
                  <>
                    <ChevronRight aria-hidden="true" size={14} />
                    <span>{pageTitle}</span>
                  </>
                ) : null}
              </p>
              <h1>{pageTitle}</h1>
            </div>
          </div>
          <NotificationCenter />
          <details className="panel-account-menu">
            <summary>
              <span className="panel-avatar">
                {session?.user.image && imageBackground(session.user.image) ? (
                  // Better Auth profile images are remote and untrusted; display only as a CSS background.
                  <span
                    aria-hidden="true"
                    className="panel-avatar__image"
                    style={imageBackground(session.user.image)}
                  />
                ) : (
                  initials(session?.user.name ?? "")
                )}
              </span>
              <span className="panel-account-menu__identity">
                <strong>{session?.user.name ?? roleLabels[role]}</strong>
                <small>{roleLabels[role]}</small>
              </span>
              <ChevronRight aria-hidden="true" className="panel-account-menu__chevron" size={15} />
            </summary>
            <div className="panel-account-menu__content">
              <span>{session?.user.email}</span>
              <Link href={`/dashboard/${role.toLowerCase()}/profile`}>
                Account profile
              </Link>
              <button disabled={isSigningOut} onClick={() => void signOut()} type="button">
                {isSigningOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          </details>
        </header>
        {signOutError ? (
          <p className="panel-signout-error" role="alert">{signOutError}</p>
        ) : null}
        <div className="management-app__content">{children}</div>
      </div>
      {role === "CUSTOMER" ? <AssistantWidget /> : null}
    </div>
  );
}

export function PanelRouteLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, status, retry } = useAuthSession();
  const role = session?.user.role;

  useEffect(() => {
    const decision = resolveDashboardGuardDecision({
      status,
      role,
      pathname: window.location.pathname,
      search: window.location.search,
      currentOrigin: window.location.origin,
    });
    if (decision.action === "redirect") {
      router.replace(decision.href);
    }
  }, [pathname, role, router, status]);

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session) {
    return <AuthSessionLoading message="Checking your Feastora account..." />;
  }
  if (role !== "ADMIN" && role !== "MANAGER" && role !== "CUSTOMER") {
    return <AuthSessionLoading message="This account does not have panel access." />;
  }

  return <ManagementPanel role={role}>{children}</ManagementPanel>;
}
