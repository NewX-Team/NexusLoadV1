"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import {
  fetchAdminCompanies,
  fetchAdminCompanyDetail,
  verifyCompanyByAdmin,
  type AdminCompanyDetailData,
  type AdminCompanyListItem,
  type AdminCompanySummary,
  type AdminCompanyVehicle,
} from "@/lib/api/admin";
import { openAuthorizedDocument } from "@/lib/api/company";
import { AdminVehicleInspectionModal } from "@/components/AdminVehicleInspectionModal";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";


type AdminGateState =
  | { status: "loading" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      summary: AdminCompanySummary;
      companies: AdminCompanyListItem[];
    };

const COMPANY_STATUS_BADGE: Record<string, string> = {
  pending:
    "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
  under_review:
    "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800",
  verified:
    "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
  rejected:
    "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
  suspended:
    "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
};

const DOC_STATUS_BADGE: Record<string, string> = {
  pending:
    "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800",
  approved:
    "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
  rejected:
    "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
};

function formatAdminDateOnly(value?: string | null): string {
  if (!value) return "-";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("id-ID", { dateStyle: "medium" });
}

export function AdminCompaniesContent() {
  const router = useRouter();
  const [gateState, setGateState] = useState<AdminGateState>({
    status: "loading",
  });

  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [selectedDetail, setSelectedDetail] =
    useState<AdminCompanyDetailData | null>(null);
  const [inspectingVehicle, setInspectingVehicle] =
    useState<AdminCompanyVehicle | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);
  const [decisionMessage, setDecisionMessage] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const loadCompanies = useCallback(
    async (status: string, search: string, signal?: AbortSignal) => {
      const res = await fetchAdminCompanies({ status, search }, signal);
      if (signal?.aborted) return;

      if (!res.ok) {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (res.status === 403) {
          setGateState({
            status: "forbidden",
            message: res.message || "Halaman ini khusus untuk Super Admin.",
          });
          return;
        }
        setGateState({ status: "error", message: res.message });
        return;
      }

      setGateState({
        status: "ready",
        summary: res.data.summary,
        companies: res.data.companies,
      });
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((meRes) => {
      if (!active || controller.signal.aborted) return;

      if (!meRes.ok) {
        if (meRes.status === 401 || meRes.status === 403) {
          router.replace("/login");
          return;
        }
        setGateState({ status: "error", message: meRes.message });
        return;
      }

      if (meRes.data.user.account_type !== "super_admin") {
        setGateState({
          status: "forbidden",
          message: "Akses ditolak. Halaman ini hanya untuk Super Admin.",
        });
        return;
      }

      void loadCompanies("", "", controller.signal);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadCompanies, router]);

  async function handleFilterSubmit(
    nextStatus = statusFilter,
    nextSearch = searchQuery
  ) {
    setIsRefreshing(true);
    await loadCompanies(nextStatus, nextSearch);
    setIsRefreshing(false);
  }

  async function handleOpenDetail(companyId: string) {
    setIsLoadingDetail(true);
    setDetailError(null);
    setDecisionError(null);
    setDecisionMessage(null);
    setReviewNote("");

    const res = await fetchAdminCompanyDetail(companyId);
    setIsLoadingDetail(false);

    if (!res.ok) {
      setDetailError(res.message);
      return;
    }

    setSelectedDetail(res.data);
  }

  async function handleDecision(decision: "verified" | "rejected") {
    if (!selectedDetail) return;

    setDecisionError(null);
    setDecisionMessage(null);

    const trimmedNote = reviewNote.trim();
    if (decision === "rejected" && trimmedNote.length < 3) {
      setDecisionError(
        "Catatan alasan penolakan minimal 3 karakter wajib diisi saat menolak verifikasi."
      );
      return;
    }

    setIsSubmittingDecision(true);
    const res = await verifyCompanyByAdmin(selectedDetail.company.id, {
      decision,
      review_note: trimmedNote || undefined,
    });

    if (!res.ok) {
      setIsSubmittingDecision(false);
      setDecisionError(res.message);
      return;
    }

    setIsSubmittingDecision(false);
    setSelectedDetail(res.data);
    setDecisionMessage(
      decision === "verified"
        ? "Perusahaan berhasil disetujui (verified)."
        : "Verifikasi perusahaan ditolak (rejected)."
    );

    await loadCompanies(statusFilter, searchQuery);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    const res = await logoutUser();
    if (res.ok) {
      router.replace("/login");
      router.refresh();
      return;
    }
    setIsLoggingOut(false);
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-6 py-4 text-sm font-medium text-zinc-700 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-purple-600 border-t-transparent" />
          Memuat konsol Super Admin...
        </div>
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-6 shadow-sm dark:border-rose-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            Akses Terbatas
          </h1>
          <p className="text-sm text-rose-700 dark:text-rose-300">
            {gateState.message}
          </p>
          <Link
            href="/dashboard"
            className="inline-flex rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Kembali ke Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { summary, companies } = gateState;

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="border-b border-purple-200/80 bg-white dark:border-purple-900/60 dark:bg-zinc-900">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-zinc-950 dark:text-zinc-50"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-purple-600 text-xs font-bold text-white">
                SA
              </span>
              <span>Nexus Load Admin</span>
            </Link>
            <span className="rounded-full bg-purple-50 px-3 py-0.5 text-xs font-semibold text-purple-700 ring-1 ring-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:ring-purple-800">
              Super Admin Console
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Dashboard
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="cursor-pointer rounded-xl border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
            >
              {isLoggingOut ? "Keluar..." : "Logout"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-6 py-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">
            Company Verification Management
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Verifikasi Perusahaan & Dokumen Legalitas
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Tinjau profil perusahaan dan dokumen legalitas sebelum mengizinkan
            perusahaan beroperasi sebagai penyedia kapasitas armada.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Total Perusahaan
            </p>
            <p className="mt-1 text-2xl font-bold text-zinc-950 dark:text-zinc-50">
              {summary.total}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-sm dark:border-amber-900/60 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Pending</p>
            <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
              {summary.pending}
            </p>
          </div>
          <div className="rounded-2xl border border-sky-200/80 bg-white p-4 shadow-sm dark:border-sky-900/60 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Under Review
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-600 dark:text-sky-400">
              {summary.under_review}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-sm dark:border-emerald-900/60 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Verified</p>
            <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.verified}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-200/80 bg-white p-4 shadow-sm dark:border-rose-900/60 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Rejected</p>
            <p className="mt-1 text-2xl font-bold text-rose-600 dark:text-rose-400">
              {summary.rejected}
            </p>
          </div>
        </div>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleFilterSubmit();
            }}
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama perusahaan..."
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />

            <select
              value={statusFilter}
              onChange={(e) => {
                const next = e.target.value;
                setStatusFilter(next);
                void handleFilterSubmit(next, searchQuery);
              }}
              className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="under_review">under_review</option>
              <option value="pending">pending</option>
              <option value="verified">verified</option>
              <option value="rejected">rejected</option>
              <option value="suspended">suspended</option>
            </select>

            <button
              type="submit"
              disabled={isRefreshing}
              className="cursor-pointer rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {isRefreshing ? "Memuat..." : "Cari"}
            </button>
          </form>

          {detailError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
            >
              {detailError}
            </div>
          )}

          {companies.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-200 p-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              Tidak ada perusahaan yang sesuai dengan filter.
            </div>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                    <th className="py-3 pr-4">Perusahaan</th>
                    <th className="py-3 pr-4">Industri</th>
                    <th className="py-3 pr-4">Owner</th>
                    <th className="py-3 pr-4">Dokumen</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {companies.map((comp) => (
                    <tr
                      key={comp.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-950/40"
                    >
                      <td className="py-3.5 pr-4 font-semibold text-zinc-950 dark:text-zinc-50">
                        {comp.name}
                      </td>
                      <td className="py-3.5 pr-4 text-zinc-700 dark:text-zinc-300">
                        {comp.industry_category}
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-zinc-600 dark:text-zinc-400">
                        <div className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                          {comp.owner_username || "-"}
                        </div>
                        <div>{comp.owner_email || ""}</div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-zinc-700 dark:text-zinc-300">
                        {comp.documents_count} total
                        {comp.pending_documents_count > 0 && (
                          <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                            {comp.pending_documents_count} pending
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pr-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-medium ${
                            COMPANY_STATUS_BADGE[comp.verification_status] ??
                            COMPANY_STATUS_BADGE.pending
                          }`}
                        >
                          {comp.verification_status}
                        </span>
                      </td>
                      <td className="py-3.5 text-right">
                        <button
                          type="button"
                          disabled={isLoadingDetail}
                          onClick={() => void handleOpenDetail(comp.id)}
                          className="cursor-pointer rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-60"
                        >
                          Periksa
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {selectedDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-medium ${
                      COMPANY_STATUS_BADGE[
                        selectedDetail.company.verification_status
                      ] ?? COMPANY_STATUS_BADGE.pending
                    }`}
                  >
                    {selectedDetail.company.verification_status}
                  </span>
                </div>
                <h2 className="mt-2 text-xl font-bold text-zinc-950 dark:text-zinc-50">
                  {selectedDetail.company.name}
                </h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {selectedDetail.company.industry_category}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDetail(null);
                  setInspectingVehicle(null);
                }}
                className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
                aria-label="Tutup modal"
              >
                ✕
              </button>
            </div>

            <div className="mt-5 space-y-5">
              <dl className="grid grid-cols-1 gap-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Owner Akun
                  </dt>
                  <dd className="mt-1 font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {selectedDetail.company.owner_username || "-"} (
                    {selectedDetail.company.owner_email || "-"})
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Kontak Perusahaan
                  </dt>
                  <dd className="mt-1 text-xs text-zinc-800 dark:text-zinc-200">
                    {selectedDetail.company.contact_email || "-"} •{" "}
                    {selectedDetail.company.contact_phone || "-"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Alamat
                  </dt>
                  <dd className="mt-1 text-sm text-zinc-900 dark:text-zinc-100">
                    {selectedDetail.company.address}
                  </dd>
                </div>
                {selectedDetail.company.description && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                      Deskripsi
                    </dt>
                    <dd className="mt-1 text-xs text-zinc-700 dark:text-zinc-300">
                      {selectedDetail.company.description}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Dokumen Legalitas (
                  {Array.isArray(selectedDetail.documents)
                    ? selectedDetail.documents.length
                    : "?"}
                  )
                </h3>

                {!Array.isArray(selectedDetail.documents) ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    Daftar dokumen legalitas tidak tersedia karena respons API
                    tidak sesuai kontrak.
                  </div>
                ) : selectedDetail.documents.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                    Perusahaan belum mengunggah dokumen legalitas.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDetail.documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {doc.document_type}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                                DOC_STATUS_BADGE[doc.review_status] ??
                                DOC_STATUS_BADGE.pending
                              }`}
                            >
                              {doc.review_status}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            Pengunggah: {doc.uploaded_by_username || "-"} •{" "}
                            {new Date(doc.uploaded_at).toLocaleString("id-ID")}
                          </p>
                          {doc.review_note && (
                            <p className="text-xs text-zinc-700 dark:text-zinc-300">
                              Catatan: {doc.review_note}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void openAuthorizedDocument(doc.download_url, {
                                download: false,
                                filename: doc.document_type,
                              })
                            }
                            className="cursor-pointer rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200"
                          >
                            Lihat
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void openAuthorizedDocument(doc.download_url, {
                                download: true,
                                filename: `${doc.document_type}-${doc.id.slice(0, 6)}`,
                              })
                            }
                            className="cursor-pointer rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200"
                          >
                            Unduh
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Armada Kendaraan Perusahaan (
                  {Array.isArray(selectedDetail.vehicles)
                    ? selectedDetail.vehicles.length
                    : "?"}
                  )
                </h3>

                {!Array.isArray(selectedDetail.vehicles) ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    Data armada kendaraan tidak tersedia karena respons API tidak
                    sesuai kontrak (`vehicles` hilang atau bukan array).
                    Pastikan backend Express berjalan dengan versi terbaru.
                  </div>
                ) : selectedDetail.vehicles.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                    Perusahaan belum mendaftarkan kendaraan.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDetail.vehicles.map((veh) => (
                      <div
                        key={veh.id}
                        className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                              {veh.plate_number}
                            </span>
                            <span className="text-xs text-zinc-600 dark:text-zinc-400">
                              ({veh.vehicle_type})
                            </span>
                            <OperationalStatusBadge status={veh.status} />
                            <InspectionStatusBadge
                              status={veh.inspection_status}
                            />
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            Inspeksi terakhir:{" "}
                            {veh.latest_inspection
                              ? `${formatAdminDateOnly(
                                  veh.latest_inspection.inspection_date
                                )} · Inspektur: ${
                                  veh.latest_inspection.inspected_by_username ||
                                  "-"
                                } (${
                                  typeof veh.inspections_count === "number"
                                    ? veh.inspections_count
                                    : 0
                                } riwayat)`
                              : "Belum pernah diinspeksi"}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setInspectingVehicle(veh)}
                          className="shrink-0 cursor-pointer rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-purple-700"
                        >
                          Catat Inspeksi
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <label
                  htmlFor="admin-review-note"
                  className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Keputusan Verifikasi & Catatan Pemeriksaan
                </label>

                {decisionError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    {decisionError}
                  </div>
                )}

                {decisionMessage && (
                  <div
                    role="status"
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    {decisionMessage}
                  </div>
                )}

                <textarea
                  id="admin-review-note"
                  rows={3}
                  disabled={isSubmittingDecision}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Tulis catatan pemeriksaan (wajib diisi jika menolak verifikasi)..."
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />

                <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    disabled={isSubmittingDecision}
                    onClick={() => void handleDecision("rejected")}
                    className="cursor-pointer rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingDecision}
                    onClick={() => void handleDecision("verified")}
                    className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {isSubmittingDecision ? "Menyimpan..." : "Approve (Verify)"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {inspectingVehicle && selectedDetail && (
        <AdminVehicleInspectionModal
          key={inspectingVehicle.id}
          initialVehicle={inspectingVehicle}
          companyName={selectedDetail.company.name}
          onClose={() => setInspectingVehicle(null)}
          onInspectionRecorded={async () => {
            const refreshed = await fetchAdminCompanyDetail(
              selectedDetail.company.id
            );
            if (!refreshed.ok) {
              setDetailError(refreshed.message);
              return;
            }
            setSelectedDetail(refreshed.data);
          }}
        />
      )}
    </div>
  );
}
