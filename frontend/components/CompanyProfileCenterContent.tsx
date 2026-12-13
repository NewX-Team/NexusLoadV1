"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, FileText, Shield, type LucideIcon } from "lucide-react";
import {
  fetchCompanyProfile,
  type CompanyMembershipRecord,
  type CompanyRecord,
} from "@/lib/api/company";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import { CompanyProfileSection } from "@/components/CompanyProfileSection";
import { CompanySecuritySection } from "@/components/CompanySecuritySection";
import { CompanyVerificationSection } from "@/components/CompanyVerificationSection";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsolePageHeader,
  VerificationStatusTag,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

type ProfileTabId = "company" | "security" | "documents";

const PROFILE_TABS: Array<{
  id: ProfileTabId;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    id: "company",
    label: "Profil Perusahaan",
    description: "Identitas, kontak bisnis, alamat",
    icon: Building2,
  },
  {
    id: "security",
    label: "Akun & Keamanan",
    description: "Username, email login, kata sandi",
    icon: Shield,
  },
  {
    id: "documents",
    label: "Dokumen Perusahaan",
    description: "Berkas legalitas & status verifikasi",
    icon: FileText,
  },
];

function resolveTab(rawTab: string | null): ProfileTabId {
  if (rawTab === "security" || rawTab === "documents" || rawTab === "company") {
    return rawTab;
  }
  return "company";
}

export function CompanyProfileCenterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useWorkspaceSession();

  const activeTab = resolveTab(searchParams.get("tab"));

  const [company, setCompany] = useState<CompanyRecord | null>(null);
  const [membership, setMembership] = useState<CompanyMembershipRecord | null>(
    null
  );
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadCompanyProfile = useCallback(
    async (signal?: AbortSignal) => {
      setProfileError(null);
      const res = await fetchCompanyProfile(signal);
      if (signal?.aborted) return;

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setProfileError(res.message);
        setIsLoadingProfile(false);
        return;
      }

      setCompany(res.data.company);
      setMembership(res.data.membership);
      setIsLoadingProfile(false);
    },
    [router]
  );

  const session = workspace?.session ?? null;
  const sessionAccountType = session?.user.account_type;

  useEffect(() => {
    if (!workspace || workspace.isLoading) return;
    if (!session) {
      router.replace("/login");
      return;
    }
    if (sessionAccountType !== "company") {
      return;
    }

    const controller = new AbortController();
    fetchCompanyProfile(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setProfileError(res.message);
        setIsLoadingProfile(false);
        return;
      }
      setCompany(res.data.company);
      setMembership(res.data.membership);
      setIsLoadingProfile(false);
    });
    return () => controller.abort();
  }, [workspace, session, sessionAccountType, refreshToken, router]);

  function handleSelectTab(tabId: ProfileTabId) {
    router.replace(`/dashboard/profile?tab=${tabId}`);
  }

  async function handleSyncedRefresh() {
    if (workspace) {
      await workspace.refreshSession();
    }
    await loadCompanyProfile();
  }

  if (workspace?.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat sesi pengguna...
        </div>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  if (session.user.account_type !== "company") {
    return (
      <div className="py-10">
        <ConsoleGateCard
          tone="error"
          title="Akses Khusus Akun Perusahaan"
          description="Pusat Profil Perusahaan hanya tersedia untuk akun Perusahaan (Company)."
          actions={
            <Link href="/dashboard" className={consolePrimaryBtnClass}>
              Kembali ke Dashboard
            </Link>
          }
        />
      </div>
    );
  }

  if (
    !session.company_membership ||
    session.profile_status === "company_profile_incomplete"
  ) {
    return (
      <div className="py-10">
        <ConsoleGateCard
          tone="warning"
          title="Profil Perusahaan Belum Dilengkapi"
          description="Selesaikan proses onboarding profil perusahaan terlebih dahulu sebelum mengelola pengaturan profil dan dokumen."
          actions={
            <Link href="/onboarding/company" className={consolePrimaryBtnClass}>
              Lengkapi Profil Perusahaan
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Pengaturan Organisasi & Akun"
        title="Pusat Profil Perusahaan"
        description="Kelola profil perusahaan, kredensial masuk akun pribadi Anda, serta dokumen legalitas perusahaan dalam satu ruang terstruktur."
        actions={
          <VerificationStatusTag
            status={
              company?.verification_status ??
              session.company_membership.verification_status
            }
          />
        }
      />

      {profileError && (
        <ConsoleAlert tone="error" title="Gagal Memuat Profil Perusahaan">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{profileError}</span>
            <button
              type="button"
              onClick={() => {
                setIsLoadingProfile(true);
                setRefreshToken((prev) => prev + 1);
              }}
              className={consoleSecondaryBtnClass}
            >
              Coba Lagi
            </button>
          </div>
        </ConsoleAlert>
      )}

      {/* Mobile & Tablet Horizontal Section Tabs */}
      <nav
        aria-label="Navigasi bagian Pusat Profil"
        className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:hidden"
      >
        {PROFILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[6px] border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                isActive
                  ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                  : "border-[#18324B]/18 bg-[#FBF9F4] text-[#18324B] hover:bg-[#ECE7DA]"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? "text-[#C8754D]" : "text-[#18324B]/70"
                }`}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Split Profile Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Desktop Left Section Navigation */}
        <aside className="hidden lg:sticky lg:top-24 lg:col-span-3 lg:block">
          <nav
            aria-label="Menu bagian Pusat Profil"
            className={`${consolePanelClass} divide-y divide-[#18324B]/12 overflow-hidden`}
          >
            {PROFILE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                    isActive
                      ? "border-l-[3px] border-[#C8754D] bg-[#F4F1E8] pl-[13px]"
                      : "bg-[#FBF9F4] hover:bg-[#F4F1E8]/60"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      isActive ? "text-[#9A4B28]" : "text-[#18324B]/68"
                    }`}
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span
                      className={`block text-xs font-bold ${
                        isActive ? "text-[#18324B]" : "text-[#18324B]/84"
                      }`}
                    >
                      {tab.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[#18324B]/62">
                      {tab.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Profile Content Panel */}
        <div className="min-w-0 lg:col-span-9">
          {isLoadingProfile ? (
            <div
              className={`${consolePanelClass} flex items-center gap-3 p-6 text-sm text-[#18324B]/74`}
            >
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
              <span>Memuat data profil dari server...</span>
            </div>
          ) : activeTab === "company" ? (
            company && membership ? (
              <CompanyProfileSection
                key={company.id}
                company={company}
                membership={membership}
                onProfileUpdated={(updatedCompany) => {
                  setCompany(updatedCompany);
                  void workspace?.refreshSession();
                }}
              />
            ) : (
              <ConsoleAlert tone="error">
                Data profil perusahaan tidak tersedia saat ini.
              </ConsoleAlert>
            )
          ) : activeTab === "security" ? (
            <CompanySecuritySection
              key={session.user.id}
              user={session.user}
              membership={session.company_membership}
              onUserUpdated={() => {
                void workspace?.refreshSession();
              }}
            />
          ) : (
            <CompanyVerificationSection
              verificationStatus={
                company?.verification_status ??
                session.company_membership.verification_status
              }
              onVerificationUpdated={() => {
                void handleSyncedRefresh();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
