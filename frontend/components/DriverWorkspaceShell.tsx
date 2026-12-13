"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ClipboardList,
  Home,
  Route,
  ShieldAlert,
  User,
  type LucideIcon,
} from "lucide-react";
import { logoutUser } from "@/lib/api/auth";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import {
  AccountMenu,
  buildAccountMonogram,
} from "@/components/AccountMenu";
import {
  ConsoleGateCard,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface DriverNavItem {
  id: "home" | "trips" | "history" | "profile";
  label: string;
  mobileLabel: string;
  href: string;
  icon: LucideIcon;
}

const DRIVER_NAV_ITEMS: DriverNavItem[] = [
  {
    id: "home",
    label: "Beranda Tugas",
    mobileLabel: "Beranda",
    href: "/dashboard",
    icon: Home,
  },
  {
    id: "trips",
    label: "Perjalanan Saya",
    mobileLabel: "Perjalanan",
    href: "/dashboard/my-trips",
    icon: Route,
  },
  {
    id: "history",
    label: "Riwayat & Laporan",
    mobileLabel: "Riwayat",
    href: "/dashboard/my-trips/history",
    icon: ClipboardList,
  },
  {
    id: "profile",
    label: "Akun & SIM",
    mobileLabel: "Akun",
    href: "/dashboard/driver-profile",
    icon: User,
  },
];

function NexusLoadDriverMark() {
  return (
    <svg
      width="26"
      height="26"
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

function resolveActiveDriverNav(pathname: string | null): DriverNavItem["id"] {
  if (!pathname || pathname === "/dashboard") {
    return "home";
  }
  if (pathname.startsWith("/dashboard/my-trips/history")) {
    return "history";
  }
  if (pathname.startsWith("/dashboard/my-trips")) {
    return "trips";
  }
  if (pathname.startsWith("/dashboard/driver-profile")) {
    return "profile";
  }
  return "home";
}

export function DriverWorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const workspace = useWorkspaceSession();

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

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
      setLogoutError("Gagal keluar dari sesi pengemudi.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  if (workspace?.isLoading) {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-5 py-10 font-sans text-[#18324B]">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat ruang tugas pengemudi...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    if (workspace?.errorMessage) {
      return (
        <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-5 py-10 font-sans text-[#18324B]">
          <ConsoleGateCard
            tone="error"
            title="Gagal Memuat Sesi Pengemudi"
            description={workspace.errorMessage}
            actions={
              <>
                <button
                  type="button"
                  onClick={() => void workspace.refreshSession()}
                  className={consolePrimaryBtnClass}
                >
                  Coba Lagi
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
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-5 py-10 font-sans text-[#18324B]">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Mengalihkan ke halaman masuk...</span>
        </div>
      </div>
    );
  }

  if (session.user.account_type !== "driver") {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#F4F1E8] px-5 py-10 font-sans text-[#18324B]">
        <ConsoleGateCard
          tone="error"
          title="Akses Khusus Pengemudi"
          description="Halaman ini hanya tersedia untuk akun Pengemudi (Driver) yang terdaftar di Nexus Load."
          actions={
            <Link href="/dashboard" className={consolePrimaryBtnClass}>
              Kembali ke Ruang Kerja Utama
            </Link>
          }
        />
      </div>
    );
  }

  const activeNavId = resolveActiveDriverNav(pathname);
  const driverProfile = session.driver_profile;
  const driverDisplayName = driverProfile?.full_name || session.user.username;
  const companyDisplayName = driverProfile?.company_name || "Armada Mitra";

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-[#F4F1E8] font-sans text-[#18324B] lg:flex-row">
      {/* Desktop Left Operations Navigation Rail */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#102336] bg-[#18324B] text-[#F4F1E8] lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#F4F1E8]/12 px-4">
          <Link
            href="/dashboard"
            className="inline-flex min-w-0 items-center gap-2.5 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
          >
            <NexusLoadDriverMark />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-[#F4F1E8]">
                Nexus Load
              </p>
              <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-[#C8754D]">
                Driver Operations
              </p>
            </div>
          </Link>
        </div>

        <nav
          aria-label="Navigasi operasional pengemudi"
          className="flex-1 space-y-1 px-3 py-5"
        >
          <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F4F1E8]/52">
            OPERASIONAL LAPANGAN
          </p>
          <ul className="space-y-1">
            {DRIVER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeNavId === item.id;
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-2.5 rounded-[4px] px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#C8754D] ${
                      isActive
                        ? "border-l-[3px] border-[#C8754D] bg-[#22415E] pl-[9px] font-semibold text-[#F4F1E8]"
                        : "text-[#F4F1E8]/80 hover:bg-[#F4F1E8]/8 hover:text-[#F4F1E8]"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? "text-[#C8754D]" : "text-[#F4F1E8]/72"
                      }`}
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="space-y-3 border-t border-[#F4F1E8]/12 p-3">
          <div className="rounded-[4px] border border-[#F4F1E8]/14 bg-[#102336] px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-[#F4F1E8]">
              {driverDisplayName}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-[#F4F1E8]/68">
              {companyDisplayName}
            </p>
          </div>
          <div className="rounded-[4px] border border-[#C8754D]/35 bg-[#C8754D]/12 px-3 py-2 text-[11px] leading-relaxed text-[#F4F1E8]/88">
            <p className="font-semibold text-[#C8754D]">Keselamatan Kerja</p>
            <p className="mt-0.5">
              Perbarui laporan hanya ketika kendaraan berhenti di tempat yang aman.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Top Header */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#18324B]/15 bg-[#FBF9F4] px-4 sm:px-6 lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/dashboard"
              className="inline-flex min-w-0 items-center gap-2 lg:hidden"
            >
              <NexusLoadDriverMark />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold leading-tight text-[#18324B]">
                  Nexus Load
                </p>
                <p className="truncate text-[10px] font-medium text-[#18324B]/65">
                  {companyDisplayName}
                </p>
              </div>
            </Link>

            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <span className="rounded-[4px] border border-[#18324B]/24 bg-[#ECE7DA] px-2 py-0.5 text-[11px] font-semibold text-[#18324B]">
                Pengemudi
              </span>
              <span className="truncate text-xs font-medium text-[#18324B]/74">
                Perbarui laporan ketika kendaraan berhenti di tempat yang aman.
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <AccountMenu
              triggerAriaLabel="Menu Akun Pengemudi"
              panelAriaLabel="Panel Akun dan Navigasi Pengemudi"
              identity={{
                monogram: buildAccountMonogram(driverDisplayName, "DR"),
                primaryName: driverDisplayName,
                secondaryLine: `@${session.user.username}`,
                roleLabel: "Pengemudi",
                organizationName: driverProfile?.company_name,
              }}
              navSectionLabel="NAVIGASI PENGEMUDI"
              items={[
                {
                  id: "profile",
                  label: "Profil Pengemudi",
                  description: "Data akun, perusahaan, dan informasi SIM",
                  href: "/dashboard/driver-profile",
                  icon: User,
                },
                {
                  id: "trips",
                  label: "Perjalanan Saya",
                  description: "Daftar tugas dan pelaporan lapangan",
                  href: "/dashboard/my-trips",
                  icon: Route,
                },
                {
                  id: "history",
                  label: "Riwayat Laporan",
                  description: "Log laporan dan perjalanan selesai",
                  href: "/dashboard/my-trips/history",
                  icon: ClipboardList,
                },
              ]}
              activeItemId={
                activeNavId === "home" ? null : activeNavId
              }
              onLogout={handleLogout}
              isLoggingOut={isLoggingOut}
            />
          </div>
        </header>

        {/* Mobile Safety Banner Strip */}
        <div className="border-b border-[#18324B]/12 bg-[#ECE7DA]/75 px-4 py-2 text-[11px] font-medium text-[#18324B]/82 lg:hidden">
          <div className="mx-auto flex max-w-4xl items-center gap-2">
            <ShieldAlert
              className="h-3.5 w-3.5 shrink-0 text-[#9A4B28]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span>
              Perbarui laporan ketika kendaraan berhenti di tempat yang aman.
            </span>
          </div>
        </div>

        {/* Workspace Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:py-7">
          {logoutError && (
            <div
              role="alert"
              className="mb-4 rounded-[6px] border border-[#8C3318]/45 bg-[#8C3318]/10 px-4 py-3 text-sm text-[#7C2D12]"
            >
              {logoutError}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Single-Hand Bottom Navigation for Mobile & Tablet */}
      <nav
        aria-label="Navigasi utama pengemudi"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#18324B]/18 bg-[#FBF9F4] pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-4">
          {DRIVER_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNavId === item.id;
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 border-t-2 px-1 py-1.5 text-[11px] transition-colors ${
                    isActive
                      ? "border-[#C8754D] bg-[#ECE7DA]/65 font-bold text-[#18324B]"
                      : "border-transparent font-medium text-[#18324B]/70 hover:text-[#18324B]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${
                      isActive ? "text-[#9A4B28]" : "text-[#18324B]/68"
                    }`}
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.mobileLabel}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
