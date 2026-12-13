"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, ClipboardCheck, RefreshCw, ShieldCheck } from "lucide-react";
import {
  fetchAdminCompanies,
  type AdminCompanyListItem,
  type AdminCompanySummary,
} from "@/lib/api/admin";
import { formatAdminDate } from "@/lib/admin/humanize";
import { CompanyVerificationBadge } from "@/components/AdminStatusBadges";
import {
  ConsoleAlert,
  ConsoleMetricStrip,
  ConsolePageHeader,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const EMPTY_SUMMARY: AdminCompanySummary = {
  total: 0,
  pending: 0,
  under_review: 0,
  verified: 0,
  rejected: 0,
  suspended: 0,
};

export function AdminDashboardContent() {
  const [summary, setSummary] = useState<AdminCompanySummary>(EMPTY_SUMMARY);
  const [companies, setCompanies] = useState<AdminCompanyListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadOverview = useCallback(async (signal?: AbortSignal) => {
    setErrorMessage(null);
    const res = await fetchAdminCompanies({}, signal);
    if (signal?.aborted) return;

    if (!res.ok) {
      setErrorMessage(res.message);
      setIsLoading(false);
      return;
    }

    setSummary(res.data.summary);
    setCompanies(res.data.companies);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminCompanies({}, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setErrorMessage(res.message);
        setIsLoading(false);
        return;
      }
      setSummary(res.data.summary);
      setCompanies(res.data.companies);
      setIsLoading(false);
    });
    return () => controller.abort();
  }, [refreshToken]);

  async function handleRefresh() {
    setIsLoading(true);
    await loadOverview();
  }

  const priorityQueue = useMemo(() => {
    const priorityOrder: Record<string, number> = {
      under_review: 1,
      pending: 2,
      rejected: 3,
      suspended: 4,
      verified: 5,
    };

    return companies
      .filter((company) => company.verification_status !== "verified")
      .sort((a, b) => {
        const rankDiff =
          (priorityOrder[a.verification_status] ?? 9) -
          (priorityOrder[b.verification_status] ?? 9);
        if (rankDiff !== 0) return rankDiff;
        return b.created_at.localeCompare(a.created_at);
      });
  }, [companies]);

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Pengawasan Platform"
        title="Ringkasan Administrasi"
        description="Pantau antrean verifikasi perusahaan, periksa kelengkapan dokumen legalitas, dan kelola inspeksi teknis armada di platform Nexus Load."
        actions={
          <>
            <button
              type="button"
              onClick={handleRefresh}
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
            <Link
              href="/admin/companies?status=under_review"
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              <ShieldCheck className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              <span>Antrean Verifikasi</span>
            </Link>
          </>
        }
      />

      {errorMessage && (
        <ConsoleAlert tone="error" title="Gagal Memuat Ringkasan Administrasi">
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

      <ConsoleMetricStrip
        items={[
          {
            label: "Perlu Tinjauan",
            value: isLoading ? "-" : summary.under_review,
            note: "Dokumen siap diperiksa",
            accent: summary.under_review > 0 ? "terracotta" : "default",
          },
          {
            label: "Menunggu Dokumen",
            value: isLoading ? "-" : summary.pending,
            note: "Belum unggah berkas lengkap",
          },
          {
            label: "Terverifikasi",
            value: isLoading ? "-" : summary.verified,
            note: "Aktif di operasional platform",
            accent: "navy",
          },
          {
            label: "Ditolak",
            value: isLoading ? "-" : summary.rejected,
            note: "Perlu pembaruan perusahaan",
            accent: summary.rejected > 0 ? "danger" : "default",
          },
          {
            label: "Total Perusahaan",
            value: isLoading ? "-" : summary.total,
            note:
              summary.suspended > 0
                ? `${summary.suspended} ditangguhkan`
                : "Terdaftar di platform",
          },
        ]}
      />

      {/* Priority verification work queue */}
      <section className={`${consolePanelClass} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-[#18324B]/14 bg-[#F4F1E8]/55 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#18324B]">
              Antrean Tindak Lanjut Perusahaan
            </h2>
            <p className="mt-0.5 text-xs text-[#18324B]/70">
              Diurutkan berdasarkan status yang paling membutuhkan pemeriksaan Super Admin terlebih dahulu.
            </p>
          </div>

          <Link
            href="/admin/companies"
            className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-9`}
          >
            <span>Lihat Semua Perusahaan</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
          </Link>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-3 px-5 py-10 text-sm text-[#18324B]/72">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            <span>Memuat data perusahaan dari server...</span>
          </div>
        ) : priorityQueue.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-semibold text-[#18324B]">
              Tidak ada perusahaan yang menunggu tinjauan verifikasi saat ini.
            </p>
            <p className="mt-1 text-xs text-[#18324B]/68">
              Semua perusahaan terdaftar saat ini berstatus Terverifikasi. Anda dapat memeriksa daftar perusahaan lengkap atau mengelola inspeksi kendaraan.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <Link href="/admin/companies" className={consoleSecondaryBtnClass}>
                Buka Daftar Perusahaan
              </Link>
              <Link href="/admin/inspections" className={consolePrimaryBtnClass}>
                Kelola Inspeksi Kendaraan
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop & tablet table */}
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
                      Dokumen
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status Verifikasi
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Tanggal Daftar
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Tindakan
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18324B]/10 bg-[#FBF9F4]">
                  {priorityQueue.slice(0, 8).map((company) => (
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
                      <td className="px-4 py-3.5 text-xs text-[#18324B]/78">
                        <p className="font-medium text-[#18324B]">
                          {company.owner_username || "-"}
                        </p>
                        <p className="font-mono text-[11px] text-[#18324B]/62">
                          {company.owner_email || "-"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#18324B]/80">
                        <span className="font-mono font-semibold text-[#18324B]">
                          {company.documents_count}
                        </span>{" "}
                        berkas
                        {company.pending_documents_count > 0 && (
                          <span className="mt-0.5 block font-semibold text-[#9A4B28]">
                            {company.pending_documents_count} menunggu tinjauan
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
                          Periksa Perusahaan
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile structured list */}
            <div className="divide-y divide-[#18324B]/12 md:hidden">
              {priorityQueue.slice(0, 8).map((company) => (
                <div key={company.id} className="space-y-2.5 px-4 py-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#18324B]">
                        {company.name}
                      </p>
                      <p className="text-xs text-[#18324B]/65">
                        {company.industry_category} · Daftar{" "}
                        {formatAdminDate(company.created_at)}
                      </p>
                    </div>
                    <CompanyVerificationBadge
                      status={company.verification_status}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#18324B]/75">
                    <span>
                      {company.documents_count} berkas
                      {company.pending_documents_count > 0
                        ? ` (${company.pending_documents_count} menunggu tinjauan)`
                        : ""}
                    </span>
                    <Link
                      href={`/admin/companies/detail?id=${encodeURIComponent(
                        company.id
                      )}`}
                      className="inline-flex min-h-11 items-center justify-center rounded-[6px] border border-[#18324B]/25 bg-[#F4F1E8] px-3.5 py-2 text-xs font-semibold text-[#18324B] hover:bg-[#ECE7DA]"
                    >
                      Periksa Perusahaan
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Two functional administrative domains */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className={`${consolePanelClass} flex flex-col justify-between p-5`}>
          <div>
            <div className="flex items-center gap-2.5 text-[#18324B]">
              <Building2 className="h-4 w-4 text-[#C8754D]" strokeWidth={1.8} />
              <h2 className="text-base font-bold">
                Verifikasi & Kepatuhan Legalitas Perusahaan
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#18324B]/74">
              Keputusan verifikasi menentukan kesiapan operasional akun perusahaan. Perusahaan yang disetujui dapat mengelola pengemudi, menerbitkan perjalanan, dan memakai analisis muatan balik.
            </p>
            <dl className="mt-4 grid grid-cols-3 divide-x divide-[#18324B]/12 rounded-[4px] border border-[#18324B]/14 bg-[#F4F1E8] py-2.5 text-center">
              <div className="px-2">
                <dt className="text-[11px] font-medium text-[#18324B]/65">
                  Perlu Tinjauan
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold text-[#9A4B28]">
                  {isLoading ? "-" : summary.under_review}
                </dd>
              </div>
              <div className="px-2">
                <dt className="text-[11px] font-medium text-[#18324B]/65">
                  Ditolak
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold text-[#7C2D12]">
                  {isLoading ? "-" : summary.rejected}
                </dd>
              </div>
              <div className="px-2">
                <dt className="text-[11px] font-medium text-[#18324B]/65">
                  Ditangguhkan
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold text-[#18324B]">
                  {isLoading ? "-" : summary.suspended}
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-4 flex flex-wrap gap-2.5 border-t border-[#18324B]/12 pt-4">
            <Link
              href="/admin/companies?status=under_review"
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              Tinjau Antrean ({isLoading ? "-" : summary.under_review})
            </Link>
            <Link
              href="/admin/companies"
              className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
            >
              Semua Perusahaan
            </Link>
          </div>
        </section>

        <section className={`${consolePanelClass} flex flex-col justify-between p-5`}>
          <div>
            <div className="flex items-center gap-2.5 text-[#18324B]">
              <ClipboardCheck
                className="h-4 w-4 text-[#C8754D]"
                strokeWidth={1.8}
              />
              <h2 className="text-base font-bold">
                Otoritas Inspeksi Resmi Kendaraan
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#18324B]/74">
              Catatan inspeksi hanya dapat diterbitkan oleh Super Admin dan tersimpan secara historis. Kondisi inspeksi (<span className="font-semibold text-[#18324B]">Layak jalan</span>, <span className="font-semibold text-[#9A4B28]">Perlu perhatian</span>, atau <span className="font-semibold text-[#7C2D12]">Tidak layak jalan</span>) terpisah dari status operasional armada yang dikelola perusahaan.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#18324B]/12 pt-4">
            <span className="text-xs text-[#18324B]/68">
              Pilih perusahaan untuk melihat armada dan mencatat inspeksi.
            </span>
            <Link
              href="/admin/inspections"
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              <ClipboardCheck className="h-4 w-4" strokeWidth={1.8} />
              <span>Buka Inspeksi Kendaraan</span>
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
