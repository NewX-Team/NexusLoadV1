"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ExternalLink, FileText, Upload } from "lucide-react";
import {
  fetchCompanyDocuments,
  openAuthorizedDocument,
  uploadCompanyDocument,
  type CompanyDocumentRecord,
} from "@/lib/api/company";
import {
  ConsoleAlert,
  VerificationStatusTag,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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
    tone: "warning" | "info" | "success" | "error";
  }
> = {
  pending: {
    title: "Menunggu Pengajuan Dokumen & Verifikasi",
    description:
      "Silakan unggah dokumen legalitas perusahaan (NIB/NPWP/SIUP) agar Super Admin dapat memverifikasi akun Anda. Perusahaan pending tetap dapat mencari transportasi, namun belum boleh menawarkan kapasitas armada atau mendaftarkan pengemudi.",
    tone: "warning",
  },
  under_review: {
    title: "Sedang Dalam Pemeriksaan Super Admin (under_review)",
    description:
      "Dokumen legalitas perusahaan Anda telah diterima dan sedang ditinjau oleh tim Super Admin. Anda tetap dapat mencari layanan transportasi sambil menunggu persetujuan.",
    tone: "info",
  },
  verified: {
    title: "Perusahaan Terverifikasi (verified)",
    description:
      "Perusahaan Anda telah terverifikasi dan dapat beroperasi penuh sebagai pencari maupun penyedia kapasitas armada. Status inspeksi masing-masing kendaraan tetap dikelola terpisah.",
    tone: "success",
  },
  rejected: {
    title: "Verifikasi Perusahaan Ditolak (rejected)",
    description:
      "Pengajuan verifikasi sebelumnya ditolak. Periksa catatan penolakan pada dokumen di bawah ini, lalu unggah dokumen perbaikan untuk mengajukan pemeriksaan ulang.",
    tone: "error",
  },
  suspended: {
    title: "Akun Perusahaan Ditangguhkan (suspended)",
    description:
      "Perusahaan Anda saat ini ditangguhkan. Hubungi administrator platform untuk informasi lebih lanjut.",
    tone: "error",
  },
};

const DOC_STATUS_CLASS: Record<string, string> = {
  pending: "border-[#C8754D]/55 bg-[#C8754D]/14 text-[#8C3F19]",
  approved: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  rejected: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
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
    <section id="verifikasi" className={`${consolePanelClass} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#18324B]/12 pb-4">
        <div>
          <h2 className="text-base font-bold text-[#18324B]">
            Verifikasi Perusahaan &amp; Dokumen Legalitas
          </h2>
          <p className="mt-0.5 text-xs text-[#18324B]/70">
            Unggah dokumen legalitas perusahaan untuk diverifikasi oleh Super
            Admin.
          </p>
        </div>

        <VerificationStatusTag status={verificationStatus} />
      </div>

      <ConsoleAlert tone={banner.tone} title={banner.title} className="mt-4">
        <p className="text-xs leading-relaxed">{banner.description}</p>
        {verificationStatus === "rejected" && latestRejectionNote && (
          <div className="mt-2.5 rounded-[4px] border border-[#8C3318]/35 bg-[#FBF9F4] px-3 py-2 text-xs text-[#7C2D12]">
            <span className="font-semibold">Catatan Penolakan Terbaru:</span>{" "}
            {latestRejectionNote}
          </div>
        )}
      </ConsoleAlert>

      {verificationStatus !== "suspended" && (
        <form
          onSubmit={handleUpload}
          className="mt-5 space-y-4 rounded-[6px] border border-[#18324B]/14 bg-[#F4F1E8] p-4"
        >
          <div className="flex items-center gap-2">
            <Upload
              className="h-4 w-4 text-[#9A4B28]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#18324B]">
              {verificationStatus === "rejected"
                ? "Ajukan Dokumen Perbaikan"
                : "Unggah Dokumen Legalitas"}
            </h3>
          </div>

          {uploadError && (
            <ConsoleAlert tone="error">
              <span className="text-xs">{uploadError}</span>
            </ConsoleAlert>
          )}

          {uploadSuccess && (
            <ConsoleAlert tone="success">
              <span className="text-xs">{uploadSuccess}</span>
            </ConsoleAlert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="doc-type-input"
                className="block text-xs font-semibold text-[#18324B]"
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
                className={`mt-1.5 ${consoleInputClass}`}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUGGESTED_DOCUMENT_TYPES.map((typeOption) => {
                  const isSelected =
                    documentType.trim().toLowerCase() ===
                    typeOption.toLowerCase();
                  return (
                    <button
                      key={typeOption}
                      type="button"
                      disabled={isUploading}
                      onClick={() => setDocumentType(typeOption)}
                      className={`cursor-pointer rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        isSelected
                          ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                          : "border-[#18324B]/20 bg-[#FBF9F4] text-[#18324B]/78 hover:bg-[#ECE7DA]"
                      }`}
                    >
                      {typeOption}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="doc-file-input"
                className="block text-xs font-semibold text-[#18324B]"
              >
                File Dokumen (PDF, JPG, JPEG, PNG · Maks. 10 MB)
              </label>
              <input
                key={fileInputKey}
                id="doc-file-input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                disabled={isUploading}
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="mt-1.5 block min-h-10 w-full cursor-pointer rounded-[6px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-1.5 text-xs text-[#18324B] file:mr-3 file:cursor-pointer file:rounded-[4px] file:border file:border-[#18324B]/20 file:bg-[#ECE7DA] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#18324B] hover:file:bg-[#E2DDD0]"
              />
              {selectedFile && (
                <p className="mt-1.5 font-mono text-[11px] text-[#18324B]/70">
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
              className={consolePrimaryBtnClass}
            >
              {isUploading && (
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#F4F1E8] border-t-transparent" />
              )}
              <span>{isUploading ? "Mengunggah..." : "Unggah Dokumen"}</span>
            </button>
          </div>
        </form>
      )}

      <div className="mt-6 space-y-3">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18324B]">
          <FileText className="h-3.5 w-3.5 text-[#18324B]/70" />
          <span>Riwayat Dokumen yang Dikirim ({documents.length})</span>
        </h3>

        {previewError && (
          <ConsoleAlert tone="error">
            <span className="text-xs">{previewError}</span>
          </ConsoleAlert>
        )}

        {isLoadingDocs ? (
          <p className="text-xs text-[#18324B]/65">Memuat daftar dokumen...</p>
        ) : docsError ? (
          <ConsoleAlert tone="error">
            <span className="text-xs">{docsError}</span>
          </ConsoleAlert>
        ) : documents.length === 0 ? (
          <p className="rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 p-4 text-center text-xs text-[#18324B]/68">
            Belum ada dokumen legalitas yang diunggah.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4]">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#18324B]/14 bg-[#F4F1E8] text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/70">
                  <th className="px-3.5 py-2.5">Dokumen</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5">Riwayat Pemeriksaan</th>
                  <th className="px-3.5 py-2.5 text-right">Berkas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18324B]/10">
                {documents.map((doc) => (
                  <tr
                    key={doc.id}
                    className="transition-colors hover:bg-[#F4F1E8]/55"
                  >
                    <td className="px-3.5 py-3 font-semibold text-[#18324B]">
                      {doc.document_type}
                    </td>
                    <td className="px-3.5 py-3">
                      <span
                        className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          DOC_STATUS_CLASS[doc.review_status] ??
                          DOC_STATUS_CLASS.pending
                        }`}
                      >
                        {doc.review_status}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 text-[#18324B]/75">
                      <p>
                        Diunggah: {new Date(doc.uploaded_at).toLocaleString("id-ID")}
                        {doc.reviewed_at
                          ? ` · Diperiksa: ${new Date(
                              doc.reviewed_at
                            ).toLocaleString("id-ID")}`
                          : ""}
                      </p>
                      {doc.review_note && (
                        <p className="mt-1 text-[#7C2D12]">
                          <span className="font-semibold">Catatan:</span>{" "}
                          {doc.review_note}
                        </p>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleOpenFile(doc)}
                        className={`${consoleSecondaryBtnClass} min-h-8 px-2.5 py-1 text-xs`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Lihat</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
