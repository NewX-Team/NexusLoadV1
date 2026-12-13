"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import {
  fetchAdminCompanies,
  type AdminCompanyListItem,
  type AdminCompanySummary,
} from "@/lib/api/admin";
import { formatAdminDate } from "@/lib/admin/humanize";
import { CompanyVerificationBadge } from "@/components/AdminStatusBadges";
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleMetricStrip,
  ConsolePageHeader,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const ADMIN_COMPANY_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Status" },
  { value: "under_review", label: "Perlu Tinjauan" },
  { value: "pending", label: "Menunggu Dokumen" },
  { value: "verified", label: "Terverifikasi" },
  { value: "rejected", label: "Ditolak" },
  { value: "suspended", label: "Ditangguhkan" },
];

const ALLOWED_STATUS_FILTERS = new Set([
  "",
  "under_review",
  "pending",
  "verified",
  "rejected",
  "suspended",
]);

const EMPTY_SUMMARY: AdminCompanySummary = {
  total: 0,
  pending: 0,
  under_review: 0,
  verified: 0,
  rejected: 0,
  suspended: 0,
};

export function AdminCompaniesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawStatus = searchParams.get("status") ?? "";
  const activeStatus = ALLOWED_STATUS_FILTERS.has(rawStatus) ? rawStatus : "";
  const activeSearch = searchParams.get("search") ?? "";

  const [searchInput, setSearchInput] = useState(activeSearch);
  const [summary, setSummary] = useState<AdminCompanySummary>(EMPTY_SUMMARY);
  const [companies, setCompanies] = useState<AdminCompanyListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadCompanies = useCallback(
    async (statusFilter: string, searchFilter: string, signal?: AbortSignal) => {
      setErrorMessage(null);
      const res = await fetchAdminCompanies(
        {
          status: statusFilter || undefined,
          search: searchFilter.trim() || undefined,
        },
        signal
      );

      if (signal?.aborted) return;

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setErrorMessage(res.message);
        setIsLoading(false);
        return;
      }

      setSummary(res.data.summary);
      setCompanies(res.data.companies);
      setIsLoading(false);
    },
    [router]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminCompanies(
      {
        status: activeStatus || undefined,
        search: activeSearch.trim() || undefined,
      },
      controller.signal
    ).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setErrorMessage(res.message);
        setIsLoading(false);
        return;
      }
      setSummary(res.data.summary);
      setCompanies(res.data.companies);
      setIsLoading(false);
    });

    return () => controller.abort();
  }, [activeStatus, activeSearch, refreshToken, router]);

  function updateQueryParams(nextStatus: string, nextSearch: string) {
    const params = new URLSearchParams();
    if (nextStatus) params.set("status", nextStatus);
    if (nextSearch.trim()) params.set("search", nextSearch.trim());
    const qs = params.toString();
    setIsLoading(true);
    router.replace(qs ? `/admin/companies?${qs}` : "/admin/companies");
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateQueryParams(activeStatus, searchInput);
  }

  function handleStatusChange(nextStatus: string) {
    updateQueryParams(nextStatus, searchInput);
  }

  function handleResetFilters() {
    setSearchInput("");
    updateQueryParams("", "");
  }

  async function handleManualRefresh() {
    setIsLoading(true);
    await loadCompanies(activeStatus, activeSearch);
  }

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Pengelolaan Platform"
        title={
          activeStatus === "under_review"
            ? "Antrean Verifikasi Perusahaan"
            : "Perusahaan & Verifikasi"
        }
        description="Periksa profil perusahaan terdaftar, tinjau kelengkapan dokumen legalitas, dan tetapkan keputusan verifikasi atau buka manajemen inspeksi armada."
        actions={
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isLoading}
            className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>
        }
      />

      <ConsoleMetricStrip
        items={[
          {
            label: "Total Perusahaan",
            value: isLoading ? "-" : summary.total,
            note: "Terdaftar di platform",
          },
          {
            label: "Perlu Tinjauan",
            value: isLoading ? "-" : summary.under_review,
            note: "Dokumen siap diperiksa",
            accent: summary.under_review > 0 ? "terracotta" : "default",
          },
          {
            label: "Menunggu Dokumen",
            value: isLoading ? "-" : summary.pending,
            note: "Belum melengkapi berkas",
          },
          {
            label: "Terverifikasi",
            value: isLoading ? "-" : summary.verified,
            note: "Dapat beroperasi penuh",
            accent: "navy",
          },
          {
            label: "Ditolak",
            value: isLoading ? "-" : summary.rejected,
            note:
              summary.suspended > 0
                ? `${summary.suspended} ditangguhkan`
                : "Menunggu perbaikan perusahaan",
            accent: summary.rejected > 0 ? "danger" : "default",
          },
        ]}
      />

      {/* Filter and search controls */}
      <section className={`${consolePanelClass} p-4 sm:p-5`}>
        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end"
        >
          <div className="md:col-span-5">
            <label
              htmlFor="admin-company-search"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Cari Perusahaan atau Pemilik Akun
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#18324B]/48"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <input
                id="admin-company-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Nama perusahaan, kategori, username, atau email..."
                className={`${consoleInputClass} min-h-11 pl-9 sm:min-h-10`}
              />
            </div>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="admin-company-status-filter"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Status Verifikasi
            </label>
            <AppSelect
              id="admin-company-status-filter"
              value={activeStatus}
              onChange={(val) => handleStatusChange(val)}
              options={ADMIN_COMPANY_STATUS_OPTIONS}
              placeholder="Semua Status"
              minMenuWidth={220}
            />
          </div>

          <div className="flex flex-wrap gap-2 md:col-span-3 md:justify-end">
            <button
              type="submit"
              className={`${consolePrimaryBtnClass} min-h-11 flex-1 sm:min-h-10 md:flex-initial`}
            >
              Terapkan Filter
            </button>
            {(activeStatus || activeSearch || searchInput) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
              >
                Reset
              </button>
            )}
          </div>
        </form>
      </section>

      {errorMessage && (
        <ConsoleAlert tone="error" title="Gagal Memuat Daftar Perusahaan">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setRefreshToken((prev) => prev + 1)}
              className={consoleSecondaryBtnClass}
            >
              Coba Lagi
            </button>
          </div>
        </ConsoleAlert>
      )}

      {/* Company administrative table */}
      <section className={`${consolePanelClass} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8]/55 px-5 py-3.5">
          <p className="text-xs font-semibold text-[#18324B]">
            Menampilkan{" "}
            <span className="font-mono font-bold">
              {isLoading ? "-" : companies.length}
            </span>{" "}
            perusahaan
            {activeStatus ? ` · Filter status aktif` : ""}
            {activeSearch ? ` · Kata kunci "${activeSearch}"` : ""}
          </p>
          <span className="text-[11px] text-[#18324B]/65">
            Klik &ldquo;Tinjau & Detail&rdquo; untuk memeriksa dokumen legalitas dan armada
          </span>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-3 px-5 py-12 text-sm text-[#18324B]/72">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            <span>Memuat daftar perusahaan dari server...</span>
          </div>
        ) : companies.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-[#18324B]">
              Tidak ada perusahaan yang sesuai dengan kriteria saat ini.
            </p>
            <p className="mt-1 text-xs text-[#18324B]/68">
              Ubah filter status atau hapus kata kunci pencarian untuk menampilkan seluruh perusahaan.
            </p>
            {(activeStatus || activeSearch) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className={`${consoleSecondaryBtnClass} mt-4 min-h-11 sm:min-h-10`}
              >
                Tampilkan Semua Perusahaan
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop & tablet rectangular administrative table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-[#18324B]/12 text-left text-sm">
                <thead className="bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Perusahaan
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Pemilik Akun
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Kontak Resmi
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Dokumen Legalitas
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status Verifikasi
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Terdaftar
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Tindakan
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18324B]/10 bg-[#FBF9F4]">
                  {companies.map((company) => (
                    <tr
                      key={company.id}
                      className="transition-colors hover:bg-[#F4F1E8]/60"
                    >
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[#18324B]">
                          {company.name}
                        </p>
                        <p className="text-xs text-[#18324B]/65">
                          {company.industry_category}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-semibold text-[#18324B]">
                          {company.owner_username || "-"}
                        </p>
                        <p className="font-mono text-[11px] text-[#18324B]/62">
                          {company.owner_email || "-"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#18324B]/75">
                        <p className="font-mono text-[11px]">
                          {company.contact_email || "-"}
                        </p>
                        <p className="font-mono text-[11px] text-[#18324B]/62">
                          {company.contact_phone || "-"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#18324B]/80">
                        <span className="font-mono font-semibold text-[#18324B]">
                          {company.documents_count}
                        </span>{" "}
                        berkas
                        {company.pending_documents_count > 0 && (
                          <span className="mt-0.5 block font-semibold text-[#9A4B28]">
                            {company.pending_documents_count} menunggu pemeriksaan
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <CompanyVerificationBadge
                          status={company.verification_status}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-[#18324B]/72">
                        {formatAdminDate(company.created_at)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Link
                          href={`/admin/companies/detail?id=${encodeURIComponent(
                            company.id
                          )}`}
                          className="inline-flex min-h-9 items-center justify-center rounded-[6px] border border-[#18324B]/24 bg-[#F4F1E8] px-3 py-1.5 text-xs font-semibold text-[#18324B] transition-colors hover:bg-[#18324B] hover:text-[#F4F1E8]"
                        >
                          Tinjau &amp; Detail
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile card-row list */}
            <div className="divide-y divide-[#18324B]/12 md:hidden">
              {companies.map((company) => (
                <div key={company.id} className="space-y-3 px-4 py-4">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#18324B]">
                        {company.name}
                      </p>
                      <p className="text-xs text-[#18324B]/65">
                        {company.industry_category}
                      </p>
                    </div>
                    <CompanyVerificationBadge
                      status={company.verification_status}
                    />
                  </div>

                  <dl className="grid grid-cols-2 gap-2 rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-2.5 text-xs">
                    <div>
                      <dt className="text-[11px] text-[#18324B]/60">Pemilik</dt>
                      <dd className="truncate font-medium text-[#18324B]">
                        {company.owner_username || "-"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[#18324B]/60">
                        Dokumen Legalitas
                      </dt>
                      <dd className="font-medium text-[#18324B]">
                        {company.documents_count} berkas
                        {company.pending_documents_count > 0
                          ? ` (${company.pending_documents_count} baru)`
                          : ""}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#18324B]/64">
                      Daftar {formatAdminDate(company.created_at)}
                    </span>
                    <Link
                      href={`/admin/companies/detail?id=${encodeURIComponent(
                        company.id
                      )}`}
                      className={`${consolePrimaryBtnClass} min-h-11 px-4`}
                    >
                      Tinjau &amp; Detail
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
