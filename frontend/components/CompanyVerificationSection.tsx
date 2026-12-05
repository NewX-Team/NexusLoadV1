"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  fetchCompanyDocuments,
  openAuthorizedDocument,
  uploadCompanyDocument,
  type CompanyDocumentRecord,
} from "@/lib/api/company";

const SUGGESTED_DOCUMENT_TYPES = [
  "NIB",
  "NPWP",
  "SIUP",
  "Akta Pendirian",
  "Surat Domisili",
];

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];

const VERIFICATION_BANNER_META: Record<
  string,
  {
    title: string;
    description: string;
    containerClass: string;
    titleClass: string;
    textClass: string;
  }
> = {
  pending: {
    title: "Menunggu Pengajuan Dokumen & Verifikasi",
    description:
      "Silakan unggah dokumen legalitas perusahaan (NIB/NPWP/SIUP) agar Super Admin dapat memverifikasi akun Anda. Perusahaan pending tetap dapat mencari transportasi, namun belum boleh menawarkan kapasitas armada atau mendaftarkan pengemudi.",
    containerClass:
      "border-amber-200 bg-amber-50/70 dark:border-amber-900/70 dark:bg-amber-950/30",
    titleClass: "text-amber-900 dark:text-amber-200",
    textClass: "text-amber-800 dark:text-amber-300",
  },
  under_review: {
    title: "Sedang Dalam Pemeriksaan Super Admin (under_review)",
    description:
      "Dokumen legalitas perusahaan Anda telah diterima dan sedang ditinjau oleh tim Super Admin. Anda tetap dapat mencari layanan transportasi sambil menunggu persetujuan.",
    containerClass:
      "border-sky-200 bg-sky-50/70 dark:border-sky-900/70 dark:bg-sky-950/30",
    titleClass: "text-sky-900 dark:text-sky-200",
    textClass: "text-sky-800 dark:text-sky-300",
  },
  verified: {
    title: "Perusahaan Terverifikasi (verified)",
    description:
      "Perusahaan Anda telah terverifikasi dan dapat beroperasi penuh sebagai pencari maupun penyedia kapasitas armada. Status inspeksi masing-masing kendaraan tetap dikelola terpisah.",
    containerClass:
      "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/70 dark:bg-emerald-950/30",
    titleClass: "text-emerald-900 dark:text-emerald-200",
    textClass: "text-emerald-800 dark:text-emerald-300",
  },
  rejected: {
    title: "Verifikasi Perusahaan Ditolak (rejected)",
    description:
      "Pengajuan verifikasi sebelumnya ditolak. Periksa catatan penolakan pada dokumen di bawah ini, lalu unggah dokumen perbaikan untuk mengajukan pemeriksaan ulang.",
    containerClass:
      "border-rose-200 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/30",
    titleClass: "text-rose-900 dark:text-rose-200",
    textClass: "text-rose-800 dark:text-rose-300",
  },
  suspended: {
    title: "Akun Perusahaan Ditangguhkan (suspended)",
    description:
      "Perusahaan Anda saat ini ditangguhkan. Hubungi administrator platform untuk informasi lebih lanjut.",
    containerClass:
      "border-rose-200 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/30",
    titleClass: "text-rose-900 dark:text-rose-200",
    textClass: "text-rose-800 dark:text-rose-300",
  },
};

const DOC_STATUS_CLASS: Record<string, string> = {
  pending:
    "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800",
  approved:
    "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
  rejected:
    "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
};

interface CompanyVerificationSectionProps {
  verificationStatus: string;
  onVerificationUpdated: () => void;
}

export function CompanyVerificationSection({
  verificationStatus,
  onVerificationUpdated,
}: CompanyVerificationSectionProps) {
  const [documents, setDocuments] = useState<CompanyDocumentRecord[]>([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);

  const [documentType, setDocumentType] = useState("NIB");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const applyDocumentsResult = useCallback(
    (res: Awaited<ReturnType<typeof fetchCompanyDocuments>>) => {
      if (!res.ok) {
        setDocsError(res.message);
        setIsLoadingDocs(false);
        return;
      }

      setDocsError(null);
      setDocuments(res.data.documents);
      setIsLoadingDocs(false);
    },
    []
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCompanyDocuments(controller.signal).then((res) => {
      if (!active || controller.signal.aborted) return;
      applyDocumentsResult(res);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [applyDocumentsResult]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);

    const trimmedType = documentType.trim();
    if (trimmedType.length < 2 || trimmedType.length > 50) {
      setUploadError("Jenis dokumen harus terdiri dari 2 hingga 50 karakter.");
      return;
    }

    if (!selectedFile) {
      setUploadError("Pilih file dokumen (PDF, JPG, JPEG, atau PNG).");
      return;
    }

    const lowerName = selectedFile.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) =>
      lowerName.endsWith(ext)
    );
    if (!hasAllowedExt) {
      setUploadError("Format file harus PDF, JPG, JPEG, atau PNG.");
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      setUploadError("Ukuran file tidak boleh melebihi 10 MB.");
      return;
    }

    setIsUploading(true);
    const res = await uploadCompanyDocument(trimmedType, selectedFile);

    if (!res.ok) {
      setIsUploading(false);
      setUploadError(res.message);
      return;
    }

    setIsUploading(false);
    setSelectedFile(null);
    setFileInputKey((k) => k + 1);
    setUploadSuccess(
      `Dokumen berhasil diunggah. Status perusahaan kini: ${res.data.verification_status}.`
    );

    const docsRes = await fetchCompanyDocuments();
    applyDocumentsResult(docsRes);
    onVerificationUpdated();
  }

  async function handleOpenFile(doc: CompanyDocumentRecord) {
    setPreviewError(null);
    const res = await openAuthorizedDocument(doc.download_url, {
      download: false,
      filename: `${doc.document_type}.pdf`,
    });
    if (!res.ok) {
      setPreviewError(res.message);
    }
  }

  const banner =
    VERIFICATION_BANNER_META[verificationStatus] ??
    VERIFICATION_BANNER_META.pending;

  const latestRejectionNote = documents.find(
    (doc) => doc.review_status === "rejected" && doc.review_note
  )?.review_note;

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            Verifikasi Perusahaan & Dokumen Legalitas
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Unggah dokumen legalitas perusahaan untuk diverifikasi oleh Super Admin.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 font-mono text-xs font-semibold text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
          Status Verifikasi: {verificationStatus}
        </span>
      </div>

      <div className={`mt-4 rounded-xl border p-4 ${banner.containerClass}`}>
        <p className={`text-sm font-semibold ${banner.titleClass}`}>
          {banner.title}
        </p>
        <p className={`mt-1 text-sm ${banner.textClass}`}>
          {banner.description}
        </p>
        {verificationStatus === "rejected" && latestRejectionNote && (
          <div className="mt-3 rounded-lg border border-rose-300/70 bg-white/80 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-800 dark:bg-zinc-950/60 dark:text-rose-200">
            <span className="font-semibold">Catatan Penolakan Terbaru:</span>{" "}
            {latestRejectionNote}
          </div>
        )}
      </div>

      {verificationStatus !== "suspended" && (
        <form
          onSubmit={handleUpload}
          className="mt-5 space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50"
        >
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {verificationStatus === "rejected"
              ? "Ajukan Dokumen Perbaikan"
              : "Unggah Dokumen Legalitas"}
          </h3>

          {uploadError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
            >
              {uploadError}
            </div>
          )}

          {uploadSuccess && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              {uploadSuccess}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="doc-type-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Jenis Dokumen
              </label>
              <input
                id="doc-type-input"
                type="text"
                disabled={isUploading}
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                placeholder="NIB / NPWP / SIUP / Akta Pendirian"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUGGESTED_DOCUMENT_TYPES.map((typeOption) => (
                  <button
                    key={typeOption}
                    type="button"
                    disabled={isUploading}
                    onClick={() => setDocumentType(typeOption)}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                      documentType.trim().toLowerCase() ===
                      typeOption.toLowerCase()
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    }`}
                  >
                    {typeOption}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="doc-file-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                File Dokumen (PDF, JPG, JPEG, PNG • Maks. 10 MB)
              </label>
              <input
                key={fileInputKey}
                id="doc-file-input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                disabled={isUploading}
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="mt-1.5 block w-full cursor-pointer rounded-xl border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-700 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-zinc-800 hover:file:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:file:bg-zinc-800 dark:file:text-zinc-200"
              />
              {selectedFile && (
                <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Terpilih: {selectedFile.name} (
                  {(selectedFile.size / 1024).toFixed(1)} KB)
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isUploading}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading && (
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              )}
              {isUploading ? "Mengunggah..." : "Unggah Dokumen"}
            </button>
          </div>
        </form>
      )}

      <div className="mt-6 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Riwayat Dokumen yang Dikirim ({documents.length})
        </h3>

        {previewError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
          >
            {previewError}
          </div>
        )}

        {isLoadingDocs ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Memuat daftar dokumen...
          </p>
        ) : docsError ? (
          <p className="text-sm text-rose-600 dark:text-rose-400">{docsError}</p>
        ) : documents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            Belum ada dokumen legalitas yang diunggah.
          </p>
        ) : (
          <div className="space-y-2.5">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {doc.document_type}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                        DOC_STATUS_CLASS[doc.review_status] ??
                        DOC_STATUS_CLASS.pending
                      }`}
                    >
                      {doc.review_status}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Diunggah:{" "}
                    {new Date(doc.uploaded_at).toLocaleString("id-ID")}
                    {doc.reviewed_at
                      ? ` • Diperiksa: ${new Date(doc.reviewed_at).toLocaleString("id-ID")}`
                      : ""}
                  </p>
                  {doc.review_note && (
                    <p className="text-xs text-zinc-700 dark:text-zinc-300">
                      <span className="font-semibold">Catatan:</span>{" "}
                      {doc.review_note}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleOpenFile(doc)}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Lihat Dokumen
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
