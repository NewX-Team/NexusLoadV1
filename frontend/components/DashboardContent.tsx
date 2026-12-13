"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  ClipboardCheck,
  Package,
  Route,
  Truck,
  Users,
} from "lucide-react";
import {
  fetchCurrentUser,
  logoutUser,
  type AccountType,
  type AuthMeData,
} from "@/lib/api/auth";
import { formatLicenseTypeLabel } from "@/lib/api/drivers";
import { CompanyVerificationSection } from "@/components/CompanyVerificationSection";
import { CompanyShipmentSummarySection } from "@/components/CompanyShipmentSummarySection";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsolePageHeader,
  VerificationStatusTag,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

type DashboardState =
  | { status: "loading" }
  | { status: "authenticated"; profile: AuthMeData }
  | { status: "error"; message: string };

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  company: "Company (Perusahaan)",
  driver: "Driver (Pengemudi)",
  super_admin: "Super Admin",
};

const ACCOUNT_TYPE_BADGE_CLASS: Record<AccountType, string> = {
  company: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  driver: "border-[#C8754D]/55 bg-[#C8754D]/14 text-[#8C3F19]",
  super_admin: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
};

export function DashboardContent() {
  const router = useRouter();
  const workspace = useWorkspaceSession();

  const [state, setState] = useState<DashboardState>({ status: "loading" });
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const applySessionResult = useCallback(
    (result: Awaited<ReturnType<typeof fetchCurrentUser>>) => {
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          router.replace("/login");
          return;
        }

        setState({
          status: "error",
          message: result.message,
        });
        return;
      }

      setState({
        status: "authenticated",
        profile: result.data,
      });
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((result) => {
      if (!active || controller.signal.aborted) {
        return;
      }
      applySessionResult(result);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [applySessionResult]);

  async function handleRetry() {
    setState({ status: "loading" });
    const result = await fetchCurrentUser();
    applySessionResult(result);
    if (result.ok && workspace) {
      void workspace.refreshSession();
    }
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    setLogoutError(null);

    try {
      const result = await logoutUser();
      if (!result.ok) {
        setLogoutError(result.message);
        return;
      }

      router.replace("/login");
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  }

  if (state.status === "loading") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center py-14">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memeriksa sesi autentikasi...
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="py-10">
        <ConsoleGateCard
          tone="error"
          title="Gagal Memuat Sesi"
          description={state.message}
          actions={
            <>
              <button
                type="button"
                onClick={handleRetry}
                className={consolePrimaryBtnClass}
              >
                Coba Lagi
              </button>
              <Link href="/login" className={consoleSecondaryBtnClass}>
                Ke Halaman Login
              </Link>
            </>
          }
        />
      </div>
    );
  }

  const {
    user,
    company_membership,
    driver_profile,
    profile_completed,
    profile_status,
    profile_message,
  } = state.profile;

  // Company Workspace Overview (rendered inside persistent CompanyWorkspaceShell)
  if (user.account_type === "company") {
    const hasCompletedProfile =
      Boolean(company_membership) &&
      profile_status !== "company_profile_incomplete";

    if (!hasCompletedProfile || !company_membership) {
      return (
        <div className="space-y-6">
          <ConsolePageHeader
            eyebrow="Onboarding Perusahaan"
            title={`Selamat datang, ${user.username}`}
            description="Lengkapi profil perusahaan terlebih dahulu untuk mengaktifkan akses manajemen armada, perjalanan, pengiriman, dan booking."
          />

          <ConsoleGateCard
            tone="warning"
            title="Profil Perusahaan Belum Dilengkapi"
            description={
              profile_message ||
              "Akun Company Anda belum terhubung ke data perusahaan. Lengkapi profil perusahaan untuk mengaktifkan keanggotaan Owner."
            }
            badge={
              <span className="inline-flex rounded-[4px] border border-[#18324B]/25 bg-[#ECE7DA] px-2 py-0.5 text-[11px] font-semibold text-[#18324B]">
                {profile_completed ? "Profil Lengkap" : "Profil Belum Lengkap"}
              </span>
            }
            actions={
              <Link
                href="/onboarding/company"
                className={consolePrimaryBtnClass}
              >
                <span>Lengkapi Profil Perusahaan</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            }
          />
        </div>
      );
    }

    const isVerified = company_membership.verification_status === "verified";

    const quickModules = [
      {
        label: "Kelola Armada",
        desc: "Inventaris truk, kapasitas, & inspeksi",
        href: "/dashboard/fleet",
        icon: Truck,
      },
      ...(isVerified
        ? [
            {
              label: "Kelola Driver",
              desc: "Akun pengemudi & masa berlaku SIM",
              href: "/dashboard/drivers",
              icon: Users,
            },
          ]
        : []),
      {
        label: "Kelola Perjalanan",
        desc: "Rute terjadwal & laporan lapangan",
        href: "/dashboard/trips",
        icon: Route,
      },
      {
        label: "Permintaan Pengiriman",
        desc: "Daftar muatan keluar perusahaan",
        href: "/dashboard/shipments",
        icon: Package,
      },
      {
        label: "Booking",
        desc: "Pencarian trip & persetujuan muatan",
        href: "/dashboard/bookings",
        icon: ClipboardCheck,
      },
      {
        label: "Peluang Muatan Balik",
        desc: "Rekomendasi muatan kembali & pemeriksaan operasional",
        href: "/dashboard/backhaul",
        icon: ArrowLeftRight,
      },
    ];

    return (
      <div className="space-y-6">
        <ConsolePageHeader
          eyebrow="Ringkasan Perusahaan"
          title={company_membership.company_name}
          description={`${company_membership.industry_category} · Pengelola operasional dan verifikasi akun perusahaan.`}
          actions={<VerificationStatusTag status={company_membership.verification_status} />}
        />

        {/* Operational module shortcuts grid */}
        <section aria-label="Akses modul operasional">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {quickModules.map((mod) => {
              const Icon = mod.icon;
              return (
                <Link
                  key={mod.href}
                  href={mod.href}
                  className="group flex items-center justify-between gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] px-4 py-3.5 transition-colors hover:border-[#18324B]/40 hover:bg-[#ECE7DA]/65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <Icon
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#9A4B28]"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#18324B]">
                        {mod.label}
                      </p>
                      <p className="mt-0.5 text-xs text-[#18324B]/66">
                        {mod.desc}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[#18324B]/40 transition-transform group-hover:translate-x-0.5 group-hover:text-[#18324B]"
                    strokeWidth={1.8}
                  />
                </Link>
              );
            })}
          </div>
        </section>

        {/* Shipments Summary Strip & Latest Shipments Table */}
        <CompanyShipmentSummarySection />

        {/* Two-column Company Profile + Verification Document Ledger */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section
            className={`${consolePanelClass} p-5 sm:p-6 lg:col-span-5`}
          >
            <div className="flex items-center gap-2.5 border-b border-[#18324B]/12 pb-4">
              <Building2
                className="h-4 w-4 text-[#18324B]"
                strokeWidth={1.8}
              />
              <div>
                <h2 className="text-base font-bold text-[#18324B]">
                  Profil Perusahaan &amp; Akun
                </h2>
                <p className="text-xs text-[#18324B]/68">
                  Data keanggotaan dan identitas operasional perusahaan.
                </p>
              </div>
            </div>

            <dl className="mt-4 divide-y divide-[#18324B]/10 text-sm">
              <div className="py-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                  Nama Perusahaan
                </dt>
                <dd className="mt-0.5 font-semibold text-[#18324B]">
                  {company_membership.company_name}
                </dd>
              </div>
              <div className="py-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                  Kategori Industri
                </dt>
                <dd className="mt-0.5 text-[#18324B]">
                  {company_membership.industry_category}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-3 py-2.5">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                    Username
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-[#18324B]">
                    {user.username}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                    Peran Keanggotaan
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-[#18324B]">
                    {company_membership.membership_type}
                  </dd>
                </div>
              </div>
              <div className="py-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                  Email Akun
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-[#18324B]">
                  {user.email}
                </dd>
              </div>
              {company_membership.contact_email && (
                <div className="py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                    Email Operasional
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs text-[#18324B]">
                    {company_membership.contact_email}
                  </dd>
                </div>
              )}
              {company_membership.contact_phone && (
                <div className="py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                    Nomor Telepon
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs text-[#18324B]">
                    {company_membership.contact_phone}
                  </dd>
                </div>
              )}
              <div className="py-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                  Alamat
                </dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-[#18324B]/85">
                  {company_membership.address || "-"}
                </dd>
              </div>
              {company_membership.description && (
                <div className="py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/60">
                    Deskripsi
                  </dt>
                  <dd className="mt-0.5 text-xs leading-relaxed text-[#18324B]/85">
                    {company_membership.description}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <div className="lg:col-span-7">
            <CompanyVerificationSection
              verificationStatus={company_membership.verification_status}
              onVerificationUpdated={() => {
                void handleRetry();
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Non-company roles (driver and super_admin) remain outside CompanyWorkspaceShell
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-[#F4F1E8] font-sans text-[#18324B]">
      <header className="border-b border-[#18324B]/15 bg-[#FBF9F4]">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-[#18324B]"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] bg-[#18324B] font-mono text-xs font-bold text-[#F4F1E8]">
                NL
              </span>
              <span>Nexus Load</span>
            </Link>
            <span className="text-xs text-[#18324B]/40">/</span>
            <span className="text-sm font-medium text-[#18324B]/75">
              Workspace
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`rounded-[4px] border px-2.5 py-0.5 text-xs font-semibold ${ACCOUNT_TYPE_BADGE_CLASS[user.account_type]}`}
            >
              {ACCOUNT_TYPE_LABELS[user.account_type]}
            </span>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className={consoleSecondaryBtnClass}
            >
              {isLoggingOut ? "Keluar..." : "Logout"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-6 py-10">
        {logoutError && (
          <ConsoleAlert tone="error">{logoutError}</ConsoleAlert>
        )}

        <section className={`${consolePanelClass} p-6`}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9A4B28]">
            Sesi Terautentikasi
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#18324B]">
            Selamat datang, {user.username}
          </h1>

          <dl className="mt-5 grid grid-cols-1 gap-4 rounded-[6px] border border-[#18324B]/14 bg-[#F4F1E8] p-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-[#18324B]/65">
                Username
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {user.username}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[#18324B]/65">Email</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {user.email}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[#18324B]/65">
                Account Type
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {user.account_type}
              </dd>
            </div>
          </dl>
        </section>

        {user.account_type === "driver" && (
          <div className="space-y-6">
            <section className={`${consolePanelClass} p-6`}>
              <h2 className="text-lg font-semibold text-[#18324B]">
                Informasi Pengemudi (Driver Profile)
              </h2>

              {driver_profile ? (
                <dl className="mt-4 grid grid-cols-1 gap-4 rounded-[6px] border border-[#18324B]/14 bg-[#F4F1E8] p-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="text-xs text-[#18324B]/65">Nama Lengkap</dt>
                    <dd className="mt-1 text-sm font-semibold text-[#18324B]">
                      {driver_profile.full_name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#18324B]/65">Perusahaan</dt>
                    <dd className="mt-1 text-sm font-semibold text-[#18324B]">
                      {driver_profile.company_name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#18324B]/65">
                      Nomor Telepon
                    </dt>
                    <dd className="mt-1 font-mono text-sm font-medium text-[#18324B]">
                      {driver_profile.phone_number}
                    </dd>
                  </div>
                  {driver_profile.license_number && (
                    <div>
                      <dt className="text-xs text-[#18324B]/65">Nomor SIM</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                        {driver_profile.license_number}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs text-[#18324B]/65">Jenis SIM</dt>
                    <dd className="mt-1 text-sm font-medium text-[#18324B]">
                      {formatLicenseTypeLabel(driver_profile.license_type)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#18324B]/65">
                      Masa Berlaku SIM
                    </dt>
                    <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                      {driver_profile.license_expires_at}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-3 text-sm text-[#9A4B28]">
                  Profil pengemudi belum tersedia.
                </p>
              )}
            </section>

            <section className={`${consolePanelClass} p-6`}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-[#18324B]">
                    Daftar Perjalanan yang Ditugaskan
                  </h2>
                  <p className="mt-1 text-sm text-[#18324B]/74">
                    Lihat jadwal tugas perjalanan dari perusahaan serta kirim
                    laporan keberangkatan, checkpoint, insiden, dan kedatangan.
                  </p>
                </div>
                <Link
                  href="/dashboard/my-trips"
                  className={consolePrimaryBtnClass}
                >
                  Buka Perjalanan Saya
                </Link>
              </div>
            </section>
          </div>
        )}

        {user.account_type === "super_admin" && (
          <section className={`${consolePanelClass} p-6`}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#18324B]">
                  Workspace Super Admin
                </h2>
                <p className="mt-1 text-sm text-[#18324B]/74">
                  Anda masuk sebagai{" "}
                  <span className="font-semibold">super_admin</span>. Buka panel
                  verifikasi untuk memeriksa profil perusahaan dan dokumen
                  legalitasnya.
                </p>
              </div>

              <Link href="/admin/companies" className={consolePrimaryBtnClass}>
                Kelola Verifikasi Perusahaan
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
