"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Eye,
  FileText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import {
  fetchAdminCompanyDetail,
  fetchAuthorizedAdminDocumentBlob,
  verifyCompanyByAdmin,
  type AdminCompanyDetailData,
  type AdminCompanyDocument,
  type AdminCompanyVehicle,
} from "@/lib/api/admin";

type AdminVerificationDecision = "verified" | "rejected";
import { openAuthorizedDocument } from "@/lib/api/company";
import type { VehicleRecord } from "@/lib/api/vehicles";
import {
  formatAdminDate,
  formatAdminDateTime,
  formatCompanyVerificationHuman,
  formatDocumentTypeHuman,
} from "@/lib/admin/humanize";
import {
  CompanyVerificationBadge,
  DocumentReviewBadge,
} from "@/components/AdminStatusBadges";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";
import { AdminVehicleInspectionModal } from "@/components/AdminVehicleInspectionModal";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsolePageHeader,
  consoleDangerBtnClass,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface PreviewState {
  doc: AdminCompanyDocument;
  isLoading: boolean;
  objectUrl: string | null;
  contentType: string | null;
  error: string | null;
}

export function AdminCompanyDetailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const companyId = searchParams.get("id")?.trim() || "";

  const [detail, setDetail] = useState<AdminCompanyDetailData | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(companyId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const [reviewNote, setReviewNote] = useState("");
  const [confirmDecision, setConfirmDecision] =
    useState<AdminVerificationDecision | null>(null);
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionSuccess, setDecisionSuccess] = useState<string | null>(null);

  const [docActionError, setDocActionError] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);

  const [activeInspectionVehicle, setActiveInspectionVehicle] =
    useState<AdminCompanyVehicle | null>(null);

  const loadDetail = useCallback(
    async (id: string, signal?: AbortSignal) => {
      setLoadError(null);
      const res = await fetchAdminCompanyDetail(id, signal);
      if (signal?.aborted) return;

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setLoadError(res.message);
        setDetail(null);
        setIsLoading(false);
        return;
      }

      setDetail(res.data);
      setIsLoading(false);
    },
    [router]
  );

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    fetchAdminCompanyDetail(companyId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setLoadError(res.message);
        setDetail(null);
        setIsLoading(false);
        return;
      }
      setDetail(res.data);
      setIsLoading(false);
    });
    return () => controller.abort();
  }, [companyId, refreshToken, router]);

  useEffect(() => {
    const objectUrl = previewState?.objectUrl;
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [previewState?.objectUrl]);

  useEffect(() => {
    if (!previewState) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewState(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewState]);

  async function handleRefresh() {
    if (!companyId) return;
    setIsLoading(true);
    await loadDetail(companyId);
  }

  async function handleOpenDocumentTab(
    doc: AdminCompanyDocument,
    download: boolean
  ) {
    setDocActionError(null);
    const filename = `${doc.document_type}-${doc.id.slice(0, 8)}`;
    const result = await openAuthorizedDocument(doc.download_url, {
      download,
      filename,
    });
    if (!result.ok) {
      setDocActionError(result.message);
    }
  }

  async function handleOpenPreview(doc: AdminCompanyDocument) {
    setDocActionError(null);
    setPreviewState({
      doc,
      isLoading: true,
      objectUrl: null,
      contentType: null,
      error: null,
    });

    const result = await fetchAuthorizedAdminDocumentBlob(doc.download_url);
    setPreviewState((prev) => {
      if (!prev || prev.doc.id !== doc.id) {
        if (result.ok) URL.revokeObjectURL(result.objectUrl);
        return prev;
      }
      if (!result.ok) {
        return {
          ...prev,
          isLoading: false,
          error: result.message,
        };
      }
      return {
        ...prev,
        isLoading: false,
        objectUrl: result.objectUrl,
        contentType: result.contentType,
      };
    });
  }

  function handleRequestDecision(decision: AdminVerificationDecision) {
    setDecisionError(null);
    setDecisionSuccess(null);

    if (decision === "rejected" && reviewNote.trim().length < 3) {
      setDecisionError(
        "Catatan peninjauan minimal 3 karakter wajib diisi saat menolak verifikasi perusahaan."
      );
      return;
    }

    setConfirmDecision(decision);
  }

  async function handleConfirmVerification() {
    if (!detail || !confirmDecision) return;

    setDecisionError(null);
    setDecisionSuccess(null);

    const trimmedNote = reviewNote.trim();
    if (confirmDecision === "rejected" && trimmedNote.length < 3) {
      setDecisionError(
        "Catatan peninjauan minimal 3 karakter wajib diisi saat menolak verifikasi perusahaan."
      );
      setConfirmDecision(null);
      return;
    }

    setIsSubmittingDecision(true);
    try {
      const res = await verifyCompanyByAdmin(detail.company.id, {
        decision: confirmDecision,
        review_note: trimmedNote || undefined,
      });

      if (!res.ok) {
        setDecisionError(res.message);
        return;
      }

      setDetail(res.data);
      setConfirmDecision(null);
      setDecisionSuccess(
        confirmDecision === "verified"
          ? `Perusahaan ${res.data.company.name} berhasil disetujui dan berstatus Terverifikasi.`
          : `Verifikasi perusahaan ${res.data.company.name} telah ditolak beserta catatan peninjauan.`
      );
    } finally {
      setIsSubmittingDecision(false);
    }
  }

  function handleInspectionRecorded(updatedVehicle: VehicleRecord) {
    setDetail((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        vehicles: prev.vehicles.map((v) =>
          v.id === updatedVehicle.id
            ? {
                ...v,
                inspection_status: updatedVehicle.inspection_status,
                status: updatedVehicle.status,
                updated_at: updatedVehicle.updated_at,
                inspections_count: v.inspections_count + 1,
              }
            : v
        ),
      };
    });
    if (companyId) {
      void loadDetail(companyId);
    }
  }

  if (!companyId) {
    return (
      <div className="py-10">
        <ConsoleGateCard
          tone="warning"
          title="ID Perusahaan Tidak Ditemukan"
          description="Pilih salah satu perusahaan dari halaman Manajemen Perusahaan untuk meninjau profil, dokumen legalitas, dan armada kendaraannya."
          actions={
            <Link href="/admin/companies" className={consolePrimaryBtnClass}>
              Kembali ke Daftar Perusahaan
            </Link>
          }
        />
      </div>
    );
  }

  if (isLoading && !detail) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat profil lengkap perusahaan...</span>
        </div>
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div className="space-y-4 py-6">
        <Link
          href="/admin/companies"
          className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.8} />
          <span>Kembali ke Daftar Perusahaan</span>
        </Link>
        <ConsoleAlert tone="error" title="Gagal Memuat Detail Perusahaan">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {loadError ||
                "Respons detail perusahaan tidak memenuhi struktur data yang diharapkan."}
            </span>
            <button
              type="button"
              onClick={() => setRefreshToken((prev) => prev + 1)}
              className={consoleSecondaryBtnClass}
            >
              Coba Lagi
            </button>
          </div>
        </ConsoleAlert>
      </div>
    );
  }

  const vehiclesList = Array.isArray(detail.vehicles) ? detail.vehicles : null;
  const verificationMeta = formatCompanyVerificationHuman(
    detail.company.verification_status
  );
  const documents = Array.isArray(detail.documents) ? detail.documents : [];

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Pemeriksaan & Verifikasi Perusahaan"
        title={detail.company.name}
        description={`${detail.company.industry_category} · Terdaftar ${formatAdminDate(
          detail.company.created_at
        )}`}
        actions={
          <>
            <Link
              href="/admin/companies"
              className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.8} />
              <span>Daftar Perusahaan</span>
            </Link>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoading}
              className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
                strokeWidth={1.8}
              />
              <span>Muat Ulang</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        {/* Left/Main Administrative Sections */}
        <div className="space-y-6 xl:col-span-8">
          {/* 1. Identitas & Pemilik Perusahaan */}
          <section className={`${consolePanelClass} p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#18324B]/12 pb-4">
              <div className="flex items-center gap-2.5">
                <Building2
                  className="h-4 w-4 text-[#C8754D]"
                  strokeWidth={1.8}
                />
                <h2 className="text-base font-bold text-[#18324B]">
                  Identitas, Pemilik Akun &amp; Kontak Resmi
                </h2>
              </div>
              <CompanyVerificationBadge
                status={detail.company.verification_status}
              />
            </div>

            <p className="mt-3 rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] px-3.5 py-2.5 text-xs leading-relaxed text-[#18324B]/80">
              {verificationMeta.helper}
            </p>

            <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8]/55 p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Pemilik Akun
                </dt>
                <dd className="mt-1 font-semibold text-[#18324B]">
                  {detail.company.owner_username || "-"}
                </dd>
                <dd className="mt-0.5 break-all font-mono text-xs text-[#18324B]/72">
                  {detail.company.owner_email || "-"}
                </dd>
              </div>

              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8]/55 p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Kontak Operasional Perusahaan
                </dt>
                <dd className="mt-1 break-all font-mono text-xs font-semibold text-[#18324B]">
                  {detail.company.contact_email || "-"}
                </dd>
                <dd className="mt-0.5 font-mono text-xs text-[#18324B]/72">
                  {detail.company.contact_phone || "-"}
                </dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Alamat Perusahaan
                </dt>
                <dd className="mt-1 text-sm text-[#18324B]">
                  {detail.company.address || "-"}
                </dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Deskripsi Profil
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-[#18324B]/82">
                  {detail.company.description ||
                    "Tidak ada deskripsi tambahan yang dicantumkan perusahaan."}
                </dd>
              </div>

              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Tanggal Pendaftaran
                </dt>
                <dd className="mt-1 font-mono text-xs text-[#18324B]">
                  {formatAdminDateTime(detail.company.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Pembaruan Terakhir
                </dt>
                <dd className="mt-1 font-mono text-xs text-[#18324B]">
                  {formatAdminDateTime(detail.company.updated_at)}
                </dd>
              </div>
            </dl>
          </section>

          {/* 2. Dokumen Legalitas */}
          <section className={`${consolePanelClass} p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/12 pb-3.5">
              <div className="flex items-center gap-2.5">
                <FileText
                  className="h-4 w-4 text-[#C8754D]"
                  strokeWidth={1.8}
                />
                <h2 className="text-base font-bold text-[#18324B]">
                  Dokumen Legalitas ({documents.length})
                </h2>
              </div>
              <span className="text-[11px] text-[#18324B]/65">
                Diakses aman melalui sesi terautentikasi Super Admin
              </span>
            </div>

            {docActionError && (
              <ConsoleAlert tone="error" className="mt-4">
                {docActionError}
              </ConsoleAlert>
            )}

            {documents.length === 0 ? (
              <div className="mt-4 rounded-[6px] border border-dashed border-[#18324B]/24 bg-[#F4F1E8]/55 px-4 py-8 text-center text-sm text-[#18324B]/72">
                Perusahaan belum mengunggah dokumen legalitas apa pun.
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[#18324B]/12 rounded-[6px] border border-[#18324B]/14 bg-[#FBF9F4]">
                {documents.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#18324B]">
                          {formatDocumentTypeHuman(doc.document_type)}
                        </span>
                        <DocumentReviewBadge status={doc.review_status} />
                      </div>
                      <p className="text-xs text-[#18324B]/68">
                        Diunggah oleh{" "}
                        <span className="font-medium text-[#18324B]">
                          {doc.uploaded_by_username || "Perusahaan"}
                        </span>{" "}
                        · {formatAdminDateTime(doc.uploaded_at)}
                      </p>
                      {doc.review_note && (
                        <p className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] px-2.5 py-1.5 text-xs text-[#18324B]/82">
                          <span className="font-semibold">Catatan tinjauan: </span>
                          {doc.review_note}
                        </p>
                      )}
                      {doc.reviewed_at && (
                        <p className="text-[11px] text-[#18324B]/58">
                          Ditinjau oleh{" "}
                          {doc.reviewed_by_username || "Super Admin"} ·{" "}
                          {formatAdminDateTime(doc.reviewed_at)}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenPreview(doc)}
                        className={`${consoleSecondaryBtnClass} min-h-11 px-3 sm:min-h-9`}
                      >
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.8} />
                        <span>Pratinjau</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenDocumentTab(doc, false)}
                        className={`${consoleSecondaryBtnClass} min-h-11 px-3 sm:min-h-9`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
                        <span>Tab Baru</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenDocumentTab(doc, true)}
                        className={`${consoleSecondaryBtnClass} min-h-11 px-3 sm:min-h-9`}
                      >
                        <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                        <span>Unduh</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 3. Armada & Kondisi Inspeksi Perusahaan */}
          <section className={`${consolePanelClass} p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#18324B]/12 pb-3.5">
              <div>
                <div className="flex items-center gap-2.5">
                  <Truck
                    className="h-4 w-4 text-[#C8754D]"
                    strokeWidth={1.8}
                  />
                  <h2 className="text-base font-bold text-[#18324B]">
                    Armada &amp; Kondisi Inspeksi Kendaraan (
                    {vehiclesList ? vehiclesList.length : 0})
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#18324B]/68">
                  Status Operasional dikelola oleh perusahaan; Kondisi Inspeksi Resmi diterbitkan secara append-only oleh Super Admin.
                </p>
              </div>

              {vehiclesList && vehiclesList.length > 0 && (
                <Link
                  href={`/admin/inspections?companyId=${encodeURIComponent(
                    detail.company.id
                  )}`}
                  className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-9`}
                >
                  <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>Buka Pusat Inspeksi</span>
                </Link>
              )}
            </div>

            {!vehiclesList ? (
              <ConsoleAlert tone="error" className="mt-4">
                Data armada kendaraan tidak valid dari respons server. Muat ulang halaman sebelum mengambil tindakan.
              </ConsoleAlert>
            ) : vehiclesList.length === 0 ? (
              <div className="mt-4 rounded-[6px] border border-dashed border-[#18324B]/24 bg-[#F4F1E8]/55 px-4 py-8 text-center text-sm text-[#18324B]/72">
                Perusahaan ini belum mendaftarkan kendaraan pada armadanya.
              </div>
            ) : (
              <>
                <div className="mt-4 hidden overflow-x-auto rounded-[6px] border border-[#18324B]/14 md:block">
                  <table className="min-w-full divide-y divide-[#18324B]/12 text-left text-xs">
                    <thead className="bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                      <tr>
                        <th scope="col" className="px-3.5 py-2.5">
                          Kendaraan
                        </th>
                        <th scope="col" className="px-3.5 py-2.5">
                          Status Operasional
                        </th>
                        <th scope="col" className="px-3.5 py-2.5">
                          Kondisi Inspeksi
                        </th>
                        <th scope="col" className="px-3.5 py-2.5">
                          Inspeksi Terakhir
                        </th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">
                          Tindakan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#18324B]/10 bg-[#FBF9F4]">
                      {vehiclesList.map((vehicle) => (
                        <tr
                          key={vehicle.id}
                          className="transition-colors hover:bg-[#F4F1E8]/55"
                        >
                          <td className="px-3.5 py-3">
                            <p className="font-mono text-sm font-bold text-[#18324B]">
                              {vehicle.plate_number}
                            </p>
                            <p className="text-[#18324B]/70">
                              {vehicle.vehicle_type} ·{" "}
                              {vehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
                              {vehicle.max_volume_m3} m³
                            </p>
                          </td>
                          <td className="px-3.5 py-3">
                            <OperationalStatusBadge status={vehicle.status} />
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="space-y-1">
                              <InspectionStatusBadge
                                status={vehicle.inspection_status}
                              />
                              <p className="text-[11px] text-[#18324B]/64">
                                {vehicle.inspections_count} catatan
                              </p>
                            </div>
                          </td>
                          <td className="px-3.5 py-3 text-[#18324B]/78">
                            {vehicle.latest_inspection ? (
                              <div className="space-y-0.5">
                                <p className="font-mono font-semibold text-[#18324B]">
                                  {formatAdminDate(
                                    vehicle.latest_inspection.inspection_date
                                  )}
                                </p>
                                <p className="text-[11px] text-[#18324B]/65">
                                  Oleh:{" "}
                                  {vehicle.latest_inspection
                                    .inspected_by_username || "Super Admin"}
                                </p>
                              </div>
                            ) : (
                              <span className="text-[#18324B]/55">
                                Belum ada catatan
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setActiveInspectionVehicle(vehicle)}
                              className={`${consolePrimaryBtnClass} min-h-9 px-3 py-1.5 text-xs`}
                            >
                              <ClipboardCheck
                                className="h-3.5 w-3.5"
                                strokeWidth={1.8}
                              />
                              <span>Catat Inspeksi</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile fleet inspection list */}
                <div className="mt-4 divide-y divide-[#18324B]/12 rounded-[6px] border border-[#18324B]/14 md:hidden">
                  {vehiclesList.map((vehicle) => (
                    <div key={vehicle.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-sm font-bold text-[#18324B]">
                            {vehicle.plate_number}
                          </p>
                          <p className="text-xs text-[#18324B]/70">
                            {vehicle.vehicle_type} ·{" "}
                            {vehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
                            {vehicle.max_volume_m3} m³
                          </p>
                        </div>
                        <span className="text-[11px] font-medium text-[#18324B]/65">
                          {vehicle.inspections_count} riwayat
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-[#18324B]/65">
                          Operasional:
                        </span>
                        <OperationalStatusBadge status={vehicle.status} />
                        <span className="text-[11px] text-[#18324B]/65">
                          Inspeksi:
                        </span>
                        <InspectionStatusBadge
                          status={vehicle.inspection_status}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setActiveInspectionVehicle(vehicle)}
                        className={`${consolePrimaryBtnClass} min-h-11 w-full`}
                      >
                        <ClipboardCheck className="h-4 w-4" strokeWidth={1.8} />
                        <span>Catat &amp; Lihat Riwayat Inspeksi</span>
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>

        {/* Right Decision Panel */}
        <aside className="xl:sticky xl:top-24 xl:col-span-4">
          <section className={`${consolePanelClass} space-y-4 p-5`}>
            <div className="border-b border-[#18324B]/12 pb-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className="h-4 w-4 text-[#C8754D]"
                  strokeWidth={1.8}
                />
                <h2 className="text-base font-bold text-[#18324B]">
                  Keputusan Verifikasi Perusahaan
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#18324B]/72">
                Status saat ini akan langsung memengaruhi seluruh anggota perusahaan dan dokumen legalitas terkait.
              </p>
            </div>

            <div className="space-y-2.5 rounded-[4px] border border-[#18324B]/14 bg-[#F4F1E8] p-3.5 text-xs leading-relaxed text-[#18324B]/82">
              <p>
                <span className="font-bold text-[#18324B]">
                  Dampak Setujui (Terverifikasi):{" "}
                </span>
                Perusahaan mendapat akses penuh untuk mendaftarkan pengemudi, menerbitkan jadwal perjalanan, dan menjalankan pemindaian muatan balik.
              </p>
              <p>
                <span className="font-bold text-[#7C2D12]">
                  Dampak Tolak (Ditolak):{" "}
                </span>
                Akses fitur terverifikasi tetap dibatasi hingga perusahaan memperbaiki profil atau mengunggah ulang dokumen legalitas sesuai catatan admin.
              </p>
            </div>

            {decisionError && (
              <ConsoleAlert tone="error">{decisionError}</ConsoleAlert>
            )}
            {decisionSuccess && (
              <ConsoleAlert tone="success">{decisionSuccess}</ConsoleAlert>
            )}

            <div>
              <label
                htmlFor="admin-company-review-note"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Catatan Peninjauan{" "}
                <span className="font-normal text-[#18324B]/65">
                  (Wajib minimal 3 karakter bila menolak)
                </span>
              </label>
              <textarea
                id="admin-company-review-note"
                rows={4}
                value={reviewNote}
                onChange={(e) => {
                  setReviewNote(e.target.value);
                  setDecisionError(null);
                  setConfirmDecision(null);
                }}
                placeholder="Tuliskan hasil pemeriksaan profil perusahaan, kesesuaian dokumen NIB/NPWP/akta, atau alasan penolakan yang jelas..."
                className={consoleInputClass}
              />
              <p className="mt-1 text-[11px] text-[#18324B]/62">
                {reviewNote.trim().length} karakter tercatat
              </p>
            </div>

            {confirmDecision ? (
              <div
                role="alert"
                className={`space-y-3 rounded-[6px] border p-4 text-xs ${
                  confirmDecision === "rejected"
                    ? "border-[#8C3318]/45 bg-[#8C3318]/10 text-[#7C2D12]"
                    : "border-[#18324B]/30 bg-[#ECE7DA] text-[#18324B]"
                }`}
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={1.8}
                  />
                  <div>
                    <p className="font-bold">
                      {confirmDecision === "verified"
                        ? `Konfirmasi Persetujuan ${detail.company.name}`
                        : `Konfirmasi Penolakan ${detail.company.name}`}
                    </p>
                    <p className="mt-1 leading-relaxed">
                      {confirmDecision === "verified"
                        ? "Perusahaan akan langsung berstatus Terverifikasi dan dokumen tertunda ditandai Disetujui."
                        : "Perusahaan akan berstatus Ditolak dengan catatan peninjauan yang Anda tulis."}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmVerification()}
                    disabled={isSubmittingDecision}
                    className={`${
                      confirmDecision === "rejected"
                        ? consoleDangerBtnClass
                        : consolePrimaryBtnClass
                    } min-h-11 flex-1 sm:min-h-10`}
                  >
                    {isSubmittingDecision
                      ? "Memproses..."
                      : confirmDecision === "verified"
                      ? "Ya, Setujui Verifikasi"
                      : "Ya, Tolak Verifikasi"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDecision(null)}
                    disabled={isSubmittingDecision}
                    className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleRequestDecision("verified")}
                  disabled={isSubmittingDecision}
                  className={`${consolePrimaryBtnClass} min-h-11 w-full`}
                >
                  Setujui Verifikasi Perusahaan
                </button>
                <button
                  type="button"
                  onClick={() => handleRequestDecision("rejected")}
                  disabled={isSubmittingDecision}
                  className={`${consoleDangerBtnClass} min-h-11 w-full`}
                >
                  Tolak Verifikasi Perusahaan
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* Inline Authorized Document Preview Modal */}
      {previewState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/74 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-doc-preview-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] text-[#18324B] shadow-lg">
            <div className="flex items-center justify-between gap-3 border-b border-[#18324B]/15 bg-[#18324B] px-5 py-3.5 text-[#F4F1E8]">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#C8754D]">
                  Pratinjau Dokumen Terotorisasi
                </p>
                <h3
                  id="admin-doc-preview-title"
                  className="truncate text-sm font-bold"
                >
                  {formatDocumentTypeHuman(previewState.doc.document_type)}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleOpenDocumentTab(previewState.doc, true)
                  }
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#F4F1E8]/25 px-2.5 py-1 text-xs font-semibold text-[#F4F1E8] hover:bg-[#F4F1E8]/12"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>Unduh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewState(null)}
                  aria-label="Tutup pratinjau dokumen"
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[4px] border border-[#F4F1E8]/25 text-[#F4F1E8] hover:bg-[#F4F1E8]/12 sm:h-9 sm:w-9"
                >
                  <X className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </div>
            </div>

            <div className="flex min-h-[55vh] flex-1 items-center justify-center overflow-auto bg-[#ECE7DA]/70 p-4">
              {previewState.isLoading ? (
                <div className="flex items-center gap-2.5 text-sm font-medium text-[#18324B]">
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
                  <span>Memuat berkas dari server dengan sesi resmi...</span>
                </div>
              ) : previewState.error ? (
                <ConsoleAlert tone="error" title="Gagal Memuat Pratinjau">
                  {previewState.error}
                </ConsoleAlert>
              ) : previewState.objectUrl &&
                previewState.contentType?.includes("pdf") ? (
                <iframe
                  src={previewState.objectUrl}
                  title={`Pratinjau ${formatDocumentTypeHuman(
                    previewState.doc.document_type
                  )}`}
                  className="h-[72vh] w-full rounded-[4px] border border-[#18324B]/20 bg-[#FBF9F4]"
                />
              ) : previewState.objectUrl &&
                previewState.contentType?.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewState.objectUrl}
                  alt={formatDocumentTypeHuman(previewState.doc.document_type)}
                  className="max-h-[72vh] w-auto rounded-[4px] border border-[#18324B]/20 object-contain"
                />
              ) : (
                <div className="max-w-md space-y-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5 text-center text-sm text-[#18324B]">
                  <p className="font-semibold">
                    Format berkas tidak dapat ditampilkan langsung di pratinjau.
                  </p>
                  <p className="text-xs text-[#18324B]/72">
                    Silakan unduh atau buka di tab baru menggunakan tombol di atas.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleOpenDocumentTab(previewState.doc, true)
                    }
                    className={consolePrimaryBtnClass}
                  >
                    Unduh Dokumen
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Vehicle Inspection Modal */}
      {activeInspectionVehicle && (
        <AdminVehicleInspectionModal
          companyName={detail.company.name}
          vehicle={activeInspectionVehicle}
          onClose={() => setActiveInspectionVehicle(null)}
          onInspectionRecorded={handleInspectionRecorded}
        />
      )}
    </div>
  );
}
