"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  Building2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Shield,
  Truck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { logoutUser } from "@/lib/api/auth";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import {
  AccountMenu,
  buildAccountMonogram,
  type AccountMenuStatusBadge,
} from "@/components/AccountMenu";
import { NotificationBell } from "@/components/NotificationBell";
import {
  VerificationStatusTag,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  requiresVerification?: boolean;
  group: "UTAMA" | "OPERASIONAL" | "BISNIS" | "OPTIMASI";
}

const COMPANY_NAV_ITEMS: NavItem[] = [
  {
    label: "Ringkasan",
    href: "/dashboard",
    icon: LayoutDashboard,
    group: "UTAMA",
  },
  {
    label: "Armada",
    href: "/dashboard/fleet",
    icon: Truck,
    group: "OPERASIONAL",
  },
  {
    label: "Pengemudi",
    href: "/dashboard/drivers",
    icon: Users,
    requiresVerification: true,
    group: "OPERASIONAL",
  },
  {
    label: "Perjalanan",
    href: "/dashboard/trips",
    icon: Route,
    group: "OPERASIONAL",
  },
  {
    label: "Permintaan Muatan",
    href: "/dashboard/shipments",
    icon: Package,
    group: "BISNIS",
  },
  {
    label: "Booking",
    href: "/dashboard/bookings",
    icon: ClipboardCheck,
    group: "BISNIS",
  },
  {
    label: "Peluang Muatan Balik",
    href: "/dashboard/backhaul",
    icon: ArrowLeftRight,
    requiresVerification: true,
    group: "OPTIMASI",
  },
];

const NAV_GROUPS: Array<NavItem["group"]> = [
  "UTAMA",
  "OPERASIONAL",
  "BISNIS",
  "OPTIMASI",
];

function NexusLoadMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="5"
        fill="#102336"
        stroke="#F4F1E8"
        strokeOpacity="0.28"
        strokeWidth="1.25"
      />
      <path
        d="M7 11.5H23.5"
        stroke="#F4F1E8"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M20 8L23.75 11.5L20 15"
        stroke="#F4F1E8"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M25 20.5H8.5"
        stroke="#C8754D"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M12 17L8.25 20.5L12 24"
        stroke="#C8754D"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function getBreadcrumbSegments(pathname: string | null): string[] {
  if (pathname?.startsWith("/dashboard/profile")) {
    return ["Pengaturan", "Pusat Profil"];
  }
  const matched = COMPANY_NAV_ITEMS.find((item) =>
    item.href === "/dashboard"
      ? pathname === "/dashboard"
      : pathname?.startsWith(item.href)
  );
  if (!matched) {
    return ["Ringkasan"];
  }
  if (matched.href === "/dashboard") {
    return ["Ringkasan"];
  }
  const groupLabel: Record<NavItem["group"], string> = {
    UTAMA: "Utama",
    OPERASIONAL: "Operasional",
    BISNIS: "Bisnis",
    OPTIMASI: "Optimasi",
  };
  return [groupLabel[matched.group], matched.label];
}

function getCompanyVerificationStatusBadge(
  status?: string | null
): AccountMenuStatusBadge {
  switch ((status || "pending").toLowerCase()) {
    case "verified":
      return { label: "Terverifikasi", tone: "navy" };
    case "under_review":
      return { label: "Perlu Tinjauan", tone: "terracotta" };
    case "rejected":
      return { label: "Ditolak", tone: "danger" };
    case "suspended":
      return { label: "Ditangguhkan", tone: "danger" };
    case "pending":
    default:
      return { label: "Menunggu Dokumen", tone: "neutral" };
  }
}

function CompanyTopbarAccountMenu({
  username,
  email,
  companyName,
  membershipType,
  verificationStatus,
  onLogout,
  isLoggingOut,
}: {
  username: string;
  email: string;
  companyName: string;
  membershipType: "owner" | "member";
  verificationStatus: string;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");

  const activeItemId = pathname?.startsWith("/dashboard/profile")
    ? tabParam === "security" || tabParam === "documents"
      ? tabParam
      : "company"
    : null;

  return (
    <AccountMenu
      triggerAriaLabel="Menu Akun & Pengaturan Perusahaan"
      panelAriaLabel="Panel Akun Perusahaan"
      identity={{
        monogram: buildAccountMonogram(companyName || username, "CO"),
        primaryName: username,
        secondaryLine: email,
        organizationName: companyName,
        roleLabel: membershipType === "owner" ? "Owner" : "Member",
        statusBadge: getCompanyVerificationStatusBadge(verificationStatus),
      }}
      navSectionLabel="PENGATURAN & ORGANISASI"
      items={[
        {
          id: "company",
          label: "Profil Perusahaan",
          description: "Identitas, kontak bisnis, dan alamat",
          href: "/dashboard/profile?tab=company",
          icon: Building2,
        },
        {
          id: "security",
          label: "Akun & Keamanan",
          description: "Username, email masuk, dan kata sandi",
          href: "/dashboard/profile?tab=security",
          icon: Shield,
        },
        {
          id: "documents",
          label: "Dokumen Perusahaan",
          description: "Berkas legalitas dan status verifikasi",
          href: "/dashboard/profile?tab=documents",
          icon: FileText,
        },
      ]}
      activeItemId={activeItemId}
      onLogout={onLogout}
      isLoggingOut={isLoggingOut}
    />
  );
}

export function CompanyWorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const workspace = useWorkspaceSession();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Close mobile drawer cleanly on Escape key
  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsMobileDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileDrawerOpen]);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      const res = await logoutUser();
      if (res.ok) {
        router.replace("/login");
        router.refresh();
      }
    } finally {
      setIsLoggingOut(false);
    }
  }

  // While initial session resolves, show neutral Warm Ivory workspace loader
  if (workspace?.isLoading) {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-6 py-12 font-sans text-[#18324B]">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat ruang kerja Nexus Load...</span>
        </div>
      </div>
    );
  }

  const session = workspace?.session ?? null;

  // Preserve non-company routes cleanly (driver on /dashboard or /dashboard/my-trips, super_admin on /dashboard)
  if (!session || session.user.account_type !== "company") {
    return <>{children}</>;
  }

  const hasCompletedProfile =
    Boolean(session.company_membership) &&
    session.profile_status !== "company_profile_incomplete";

  // If company has not completed onboarding yet, show minimal topbar without full operational sidebar
  if (!hasCompletedProfile) {
    return (
      <div className="flex min-h-screen flex-1 flex-col bg-[#F4F1E8] font-sans text-[#18324B]">
        <header className="border-b border-[#18324B]/15 bg-[#FBF9F4]">
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2.5 text-sm font-bold tracking-tight text-[#18324B]"
            >
              <NexusLoadMark />
              <span>Nexus Load</span>
            </Link>

            <div className="flex items-center gap-3">
              <span className="hidden font-mono text-xs text-[#18324B]/70 sm:inline">
                {session.user.username}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className={consoleSecondaryBtnClass}
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>{isLoggingOut ? "Keluar..." : "Keluar"}</span>
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-8 sm:px-8">
          {children}
        </main>
      </div>
    );
  }

  const company = session.company_membership!;
  const isVerified = company.verification_status === "verified";
  const breadcrumbs = getBreadcrumbSegments(pathname);

  function renderNavContent(collapsed: boolean, onNavigate?: () => void) {
    return (
      <nav
        aria-label="Navigasi operasional perusahaan"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-5"
      >
        {NAV_GROUPS.map((group) => {
          const items = COMPANY_NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F4F1E8]/52">
                  {group}
                </p>
              )}

              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.href === "/dashboard"
                      ? pathname === "/dashboard"
                      : Boolean(pathname?.startsWith(item.href));
                  const isLockedByVerification =
                    Boolean(item.requiresVerification) && !isVerified;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        title={
                          collapsed
                            ? `${item.label}${
                                isLockedByVerification
                                  ? " (Menunggu verifikasi)"
                                  : ""
                              }`
                            : undefined
                        }
                        aria-current={isActive ? "page" : undefined}
                        className={`group flex min-h-10 items-center justify-between gap-2.5 rounded-[4px] px-2.5 py-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#C8754D] ${
                          isActive
                            ? "border-l-[3px] border-[#C8754D] bg-[#22415E] pl-[7px] font-semibold text-[#F4F1E8]"
                            : "text-[#F4F1E8]/78 hover:bg-[#F4F1E8]/8 hover:text-[#F4F1E8]"
                        } ${collapsed ? "justify-center px-2" : ""}`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? "text-[#C8754D]"
                                : "text-[#F4F1E8]/72 group-hover:text-[#F4F1E8]"
                            }`}
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                          {!collapsed && (
                            <span className="truncate">{item.label}</span>
                          )}
                        </span>

                        {!collapsed && isLockedByVerification && (
                          <Lock
                            className="h-3.5 w-3.5 shrink-0 text-[#C8754D]/90"
                            strokeWidth={1.8}
                            aria-label="Memerlukan verifikasi perusahaan"
                          />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="flex min-h-screen flex-1 bg-[#F4F1E8] font-sans text-[#18324B]">
      {/* Desktop persistent Deep Navy sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-[#102336] bg-[#18324B] text-[#F4F1E8] lg:sticky lg:top-0 lg:flex lg:h-screen ${
          isSidebarCollapsed ? "w-[72px]" : "w-64"
        } transition-[width] duration-200 ease-out`}
      >
        <div
          className={`flex h-16 items-center border-b border-[#F4F1E8]/12 ${
            isSidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <Link
            href="/dashboard"
            className="inline-flex min-w-0 items-center gap-2.5 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
          >
            <NexusLoadMark />
            {!isSidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-[#F4F1E8]">
                  Nexus Load
                </p>
                <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-[#F4F1E8]/58">
                  Operations Console
                </p>
              </div>
            )}
          </Link>

          {!isSidebarCollapsed && (
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(true)}
              aria-label="Perkecil sidebar navigasi"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[4px] text-[#F4F1E8]/68 transition-colors hover:bg-[#F4F1E8]/10 hover:text-[#F4F1E8]"
            >
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {isSidebarCollapsed && (
          <div className="flex justify-center border-b border-[#F4F1E8]/10 py-2">
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(false)}
              aria-label="Perluas sidebar navigasi"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[4px] text-[#F4F1E8]/72 transition-colors hover:bg-[#F4F1E8]/10 hover:text-[#F4F1E8]"
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        )}

        {renderNavContent(isSidebarCollapsed)}

        <div className="border-t border-[#F4F1E8]/12 p-3">
          {!isSidebarCollapsed ? (
            <div className="rounded-[4px] border border-[#F4F1E8]/14 bg-[#102336] px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-[#F4F1E8]">
                {company.company_name}
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#F4F1E8]/62">
                  Status: {company.verification_status}
                </span>
                {!isVerified && (
                  <Link
                    href="/dashboard#verifikasi"
                    className="text-[11px] font-semibold text-[#C8754D] hover:underline"
                  >
                    Verifikasi
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="flex justify-center">
              <span
                title={`${company.company_name} (${company.verification_status})`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#F4F1E8]/20 bg-[#102336] font-mono text-xs font-bold text-[#F4F1E8]"
              >
                {company.company_name.slice(0, 2).toUpperCase()}
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile navigation drawer */}
      {isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi perusahaan"
        >
          <div
            className="fixed inset-0 bg-[#0F2133]/70"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-[#102336] bg-[#18324B] text-[#F4F1E8]">
            <div className="flex h-16 items-center justify-between border-b border-[#F4F1E8]/12 px-4">
              <Link
                href="/dashboard"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="inline-flex items-center gap-2.5"
              >
                <NexusLoadMark />
                <div>
                  <p className="text-sm font-bold tracking-tight text-[#F4F1E8]">
                    Nexus Load
                  </p>
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#F4F1E8]/58">
                    Operations Console
                  </p>
                </div>
              </Link>

              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[4px] text-[#F4F1E8]/80 hover:bg-[#F4F1E8]/10 hover:text-[#F4F1E8]"
              >
                <X className="h-5 w-5" strokeWidth={1.8} />
              </button>
            </div>

            {renderNavContent(false, () => setIsMobileDrawerOpen(false))}

            <div className="border-t border-[#F4F1E8]/12 p-3">
              <div className="rounded-[4px] border border-[#F4F1E8]/14 bg-[#102336] px-3 py-2.5">
                <p className="truncate text-xs font-semibold text-[#F4F1E8]">
                  {company.company_name}
                </p>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-[#F4F1E8]/68">
                  {company.verification_status} · {company.membership_type}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Consistent Enterprise Top Navigation Bar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#18324B]/15 bg-[#FBF9F4] px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/20 bg-[#F4F1E8] text-[#18324B] transition-colors hover:bg-[#ECE7DA] lg:hidden"
            >
              <Menu className="h-5 w-5" strokeWidth={1.8} />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 text-xs sm:text-sm"
            >
              <Link
                href="/dashboard"
                className="hidden shrink-0 whitespace-nowrap font-medium text-[#18324B]/65 hover:text-[#18324B] lg:inline"
              >
                Nexus Load
              </Link>
              {breadcrumbs.map((segment, idx) => (
                <span key={segment} className="flex min-w-0 items-center gap-1.5">
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 text-[#18324B]/40 ${
                      idx === 0 ? "hidden lg:inline" : ""
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`whitespace-nowrap ${
                      idx === breadcrumbs.length - 1
                        ? "truncate font-semibold text-[#18324B]"
                        : "shrink-0 text-[#18324B]/65"
                    }`}
                  >
                    {segment}
                  </span>
                </span>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <div className="hidden items-center gap-2 border-r border-[#18324B]/14 pr-3 md:flex">
              <span className="hidden max-w-[180px] truncate text-xs font-semibold text-[#18324B] xl:inline">
                {company.company_name}
              </span>
              <VerificationStatusTag status={company.verification_status} />
            </div>

            <NotificationBell />

            <Suspense
              fallback={
                <span className="inline-flex h-10 w-10 rounded-[6px] border border-[#18324B]/20 bg-[#F4F1E8]" />
              }
            >
              <CompanyTopbarAccountMenu
                username={session.user.username}
                email={session.user.email}
                companyName={company.company_name}
                membershipType={company.membership_type}
                verificationStatus={company.verification_status}
                onLogout={handleLogout}
                isLoggingOut={isLoggingOut}
              />
            </Suspense>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
