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
  type AuthMeData,
} from "@/lib/api/auth";
import { CompanyVerificationSection } from "@/components/CompanyVerificationSection";
import { CompanyShipmentSummarySection } from "@/components/CompanyShipmentSummarySection";
import { AdminWorkspaceShell } from "@/components/AdminWorkspaceShell";
import { AdminDashboardContent } from "@/components/AdminDashboardContent";
import { DriverWorkspaceShell } from "@/components/DriverWorkspaceShell";
import { DriverDashboardContent } from "@/components/DriverDashboardContent";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import {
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

export function DashboardContent() {
  const router = useRouter();
  const workspace = useWorkspaceSession();

  const [state, setState] = useState<DashboardState>({ status: "loading" });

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

  if (user.account_type === "super_admin") {
    return (
      <AdminWorkspaceShell>
        <AdminDashboardContent />
      </AdminWorkspaceShell>
    );
  }

  if (user.account_type === "driver") {
    return (
      <DriverWorkspaceShell>
        <DriverDashboardContent profile={state.profile} />
      </DriverWorkspaceShell>
    );
  }

  // Fallback safeguard should not normally execute for standard roles
  return null;
}
