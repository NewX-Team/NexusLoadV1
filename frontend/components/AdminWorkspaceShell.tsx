"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  ChevronRight,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import { logoutUser } from "@/lib/api/auth";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import { AccountMenu } from "@/components/AccountMenu";
import {
  ConsoleGateCard,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface AdminNavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  group: "ADMINISTRASI" | "PENGELOLAAN" | "PEMERIKSAAN";
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    id: "overview",
    label: "Ringkasan Administrasi",
    href: "/dashboard",
    icon: LayoutDashboard,
    group: "ADMINISTRASI",
  },
  {
    id: "companies",
    label: "Perusahaan & Verifikasi",
    href: "/admin/companies",
    icon: Building2,
    group: "PENGELOLAAN",
  },
  {
    id: "verification-queue",
    label: "Antrean Verifikasi",
    href: "/admin/companies?status=under_review",
    icon: ShieldCheck,
    group: "PEMERIKSAAN",
  },
  {
    id: "inspections",
    label: "Inspeksi Kendaraan",
    href: "/admin/inspections",
    icon: ClipboardCheck,
    group: "PEMERIKSAAN",
  },
];

const ADMIN_NAV_GROUPS: Array<AdminNavItem["group"]> = [
  "ADMINISTRASI",
  "PENGELOLAAN",
  "PEMERIKSAAN",
];

function NexusLoadAdminMark() {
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

function getActiveItemId(
  pathname: string | null,
  statusParam: string | null
): string {
  if (!pathname || pathname === "/dashboard") {
    return "overview";
  }
  if (pathname.startsWith("/admin/inspections")) {
    return "inspections";
  }
  if (pathname === "/admin/companies" && statusParam === "under_review") {
    return "verification-queue";
  }
  if (pathname.startsWith("/admin/companies")) {
    return "companies";
  }
  return "overview";
}

function getAdminBreadcrumbs(
  pathname: string | null,
  statusParam: string | null
): string[] {
  if (!pathname || pathname === "/dashboard") {
    return ["Ringkasan Administrasi"];
  }
  if (pathname.startsWith("/admin/companies/detail")) {
    return ["Pengelolaan", "Perusahaan & Verifikasi", "Detail Perusahaan"];
  }
  if (pathname === "/admin/companies" && statusParam === "under_review") {
    return ["Pemeriksaan", "Antrean Verifikasi"];
  }
  if (pathname.startsWith("/admin/companies")) {
    return ["Pengelolaan", "Perusahaan & Verifikasi"];
  }
  if (pathname.startsWith("/admin/inspections")) {
    return ["Pemeriksaan", "Inspeksi Kendaraan"];
  }
  return ["Ringkasan Administrasi"];
}

function AdminSidebarNav({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const statusParam = searchParams.get("status");
  const activeId = getActiveItemId(pathname, statusParam);

  return (
    <nav
      aria-label="Navigasi konsol Super Admin"
      className="flex-1 space-y-5 overflow-y-auto px-3 py-5"
    >
      {ADMIN_NAV_GROUPS.map((group) => {
        const items = ADMIN_NAV_ITEMS.filter((item) => item.group === group);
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
                const isActive = activeId === item.id;

                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      title={collapsed ? item.label : undefined}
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

function AdminTopbarBreadcrumb() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const breadcrumbs = getAdminBreadcrumbs(pathname, searchParams.get("status"));

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs sm:text-sm"
    >
      <Link
        href="/dashboard"
        className="hidden shrink-0 whitespace-nowrap font-medium text-[#18324B]/65 hover:text-[#18324B] lg:inline"
      >
        Konsol Admin
      </Link>
      {breadcrumbs.map((segment, idx) => {
        const isLast = idx === breadcrumbs.length - 1;
        return (
          <span
            key={segment}
            className={`${
              isLast ? "flex" : "hidden md:flex"
            } min-w-0 items-center gap-1.5`}
          >
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 text-[#18324B]/40 ${
                idx === 0 ? "hidden lg:inline" : isLast ? "hidden md:inline" : ""
              }`}
              aria-hidden="true"
            />
            <span
              className={`truncate ${
                isLast
                  ? "font-semibold text-[#18324B]"
                  : "text-[#18324B]/65"
              }`}
            >
              {segment}
            </span>
          </span>
        );
      })}
    </nav>
  );
}

export function AdminWorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const workspace = useWorkspaceSession();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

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

  const session = workspace?.session ?? null;

  useEffect(() => {
    if (!workspace) return;
    if (!workspace.isLoading && !session) {
      router.replace("/login");
    }
  }, [workspace, session, router]);

  async function handleLogout() {
    setLogoutError(null);
    setIsLoggingOut(true);
    try {
      const res = await logoutUser();
      if (!res.ok) {
        setLogoutError(res.message);
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Gagal mengakhiri sesi administrator.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  if (workspace?.isLoading) {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-6 py-12 font-sans text-[#18324B]">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat konsol administrasi Nexus Load...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    if (workspace?.errorMessage) {
      return (
        <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-6 py-12 font-sans text-[#18324B]">
          <ConsoleGateCard
            tone="error"
            title="Gagal Memverifikasi Sesi Administrator"
            description={workspace.errorMessage}
            actions={
              <>
                <button
                  type="button"
                  onClick={() => void workspace.refreshSession()}
                  className={consolePrimaryBtnClass}
                >
                  Muat Ulang Sesi
                </button>
                <Link href="/login" className={consoleSecondaryBtnClass}>
                  Masuk Ulang
                </Link>
              </>
            }
          />
        </div>
      );
    }

    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-6 py-12 font-sans text-[#18324B]">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Mengalihkan ke halaman masuk...</span>
        </div>
      </div>
    );
  }

  if (session.user.account_type !== "super_admin") {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-6 py-12 font-sans text-[#18324B]">
        <ConsoleGateCard
          tone="error"
          title="Akses Konsol Administrasi Dibatasi"
          description="Halaman ini hanya tersedia untuk akun Super Admin platform Nexus Load. Akun operasional perusahaan dan pengemudi tidak memiliki izin akses ke modul administrasi."
          actions={
            <Link href="/dashboard" className={consolePrimaryBtnClass}>
              Kembali ke Ruang Kerja Utama
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-1 bg-[#F4F1E8] font-sans text-[#18324B]">
      {/* Desktop persistent Deep Navy administrative sidebar */}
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
            <NexusLoadAdminMark />
            {!isSidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-[#F4F1E8]">
                  Nexus Load
                </p>
                <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-[#C8754D]">
                  Admin Console
                </p>
              </div>
            )}
          </Link>

          {!isSidebarCollapsed && (
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(true)}
              aria-label="Perkecil sidebar administrasi"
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
              aria-label="Perluas sidebar administrasi"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[4px] text-[#F4F1E8]/72 transition-colors hover:bg-[#F4F1E8]/10 hover:text-[#F4F1E8]"
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        )}

        <Suspense fallback={<div className="flex-1" />}>
          <AdminSidebarNav collapsed={isSidebarCollapsed} />
        </Suspense>

        <div className="border-t border-[#F4F1E8]/12 p-3">
          {!isSidebarCollapsed ? (
            <div className="rounded-[4px] border border-[#F4F1E8]/14 bg-[#102336] px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-[#F4F1E8]">
                {session.user.username}
              </p>
              <p className="mt-1 text-[11px] font-medium text-[#C8754D]">
                Pengawas Platform · Super Admin
              </p>
            </div>
          ) : (
            <div className="flex justify-center">
              <span
                title={`${session.user.username} (Super Admin)`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#F4F1E8]/20 bg-[#102336] font-mono text-xs font-bold text-[#F4F1E8]"
              >
                SA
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
          aria-label="Menu navigasi konsol administrasi"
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
                <NexusLoadAdminMark />
                <div>
                  <p className="text-sm font-bold tracking-tight text-[#F4F1E8]">
                    Nexus Load
                  </p>
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#C8754D]">
                    Admin Console
                  </p>
                </div>
              </Link>

              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[4px] text-[#F4F1E8]/80 hover:bg-[#F4F1E8]/10 hover:text-[#F4F1E8]"
              >
                <X className="h-5 w-5" strokeWidth={1.8} />
              </button>
            </div>

            <Suspense fallback={<div className="flex-1" />}>
              <AdminSidebarNav
                collapsed={false}
                onNavigate={() => setIsMobileDrawerOpen(false)}
              />
            </Suspense>

            <div className="border-t border-[#F4F1E8]/12 p-3">
              <div className="rounded-[4px] border border-[#F4F1E8]/14 bg-[#102336] px-3 py-2.5">
                <p className="truncate text-xs font-semibold text-[#F4F1E8]">
                  {session.user.username}
                </p>
                <p className="mt-1 text-[11px] font-medium text-[#C8754D]">
                  Super Admin
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#18324B]/15 bg-[#FBF9F4] px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/20 bg-[#F4F1E8] text-[#18324B] transition-colors hover:bg-[#ECE7DA] lg:hidden"
            >
              <Menu className="h-5 w-5" strokeWidth={1.8} />
            </button>

            <Suspense fallback={<span className="text-sm font-semibold">Konsol Admin</span>}>
              <AdminTopbarBreadcrumb />
            </Suspense>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <AccountMenu
              triggerAriaLabel="Menu Akun Super Admin"
              panelAriaLabel="Panel Akun dan Navigasi Super Admin"
              identity={{
                monogram: "SA",
                primaryName: session.user.username,
                secondaryLine: session.user.email,
                roleLabel: "Super Admin",
                organizationName: "Konsol Platform Nexus Load",
              }}
              navSectionLabel="KONSOL ADMINISTRASI"
              items={[
                {
                  id: "overview",
                  label: "Ringkasan Administrasi",
                  description: "Antrean verifikasi dan status platform",
                  href: "/dashboard",
                  icon: LayoutDashboard,
                },
                {
                  id: "companies",
                  label: "Manajemen Perusahaan",
                  description: "Profil perusahaan, dokumen, dan verifikasi",
                  href: "/admin/companies",
                  icon: Building2,
                },
                {
                  id: "inspections",
                  label: "Inspeksi Kendaraan",
                  description: "Pencatatan kondisi teknis armada resmi",
                  href: "/admin/inspections",
                  icon: ClipboardCheck,
                },
              ]}
              activeItemId={
                pathname?.startsWith("/admin/inspections")
                  ? "inspections"
                  : pathname?.startsWith("/admin/companies")
                  ? "companies"
                  : pathname === "/dashboard"
                  ? "overview"
                  : null
              }
              onLogout={handleLogout}
              isLoggingOut={isLoggingOut}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {logoutError && (
            <div
              role="alert"
              className="mb-5 rounded-[6px] border border-[#8C3318]/45 bg-[#8C3318]/10 px-4 py-3 text-sm text-[#7C2D12]"
            >
              {logoutError}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
