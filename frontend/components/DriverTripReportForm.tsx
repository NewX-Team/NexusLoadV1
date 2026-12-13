"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Navigation,
  PlayCircle,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  submitDriverTripReport,
  type TripRecord,
  type TripReportRecord,
  type TripReportType,
} from "@/lib/api/trips";
import { DRIVER_REPORT_TYPE_META } from "@/lib/driver/humanize";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consoleInputClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const MAX_PHOTO_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB (matching uploadMiddleware.js & storage.js)
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png"]);
const ALLOWED_EXT_REGEX = /\.(jpg|jpeg|png)$/i;

interface DriverTripReportFormProps {
  trip: TripRecord;
  preferredAction?: TripReportType | null;
  onReportSubmitted: (data: {
    trip: TripRecord;
    reports: TripReportRecord[];
    message: string;
  }) => void;
}

export function DriverTripReportForm({
  trip,
  preferredAction,
  onReportSubmitted,
}: DriverTripReportFormProps) {
  const availableTypes: TripReportType[] =
    trip.status === "scheduled"
      ? ["departure"]
      : trip.status === "in_transit"
      ? ["checkpoint", "incident", "arrival"]
      : [];

  const resolvedDefaultType: TripReportType =
    preferredAction && availableTypes.includes(preferredAction)
      ? preferredAction
      : availableTypes[0] ?? "checkpoint";

  const [reportType, setReportType] =
    useState<TripReportType>(resolvedDefaultType);
  const [reportedLocation, setReportedLocation] = useState("");
  const [description, setDescription] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  const [locationError, setLocationError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [confirmArrival, setConfirmArrival] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Revoke object URL on replacement or unmount without calling setState inside effect
  useEffect(() => {
    const activeUrl = photoPreviewUrl;
    return () => {
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [photoPreviewUrl]);

  if (availableTypes.length === 0) {
    return null;
  }

  const activeMeta = DRIVER_REPORT_TYPE_META[reportType];

  function handleSelectType(nextType: TripReportType) {
    setReportType(nextType);
    setConfirmArrival(false);
    setSubmitError(null);
    setDescriptionError(null);
  }

  function handleClearPhoto() {
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setPhotoError(null);
    setFileInputKey((k) => k + 1);
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    setPhotoError(null);
    setSubmitError(null);

    const selected = event.target.files?.[0] ?? null;
    if (!selected) {
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      return;
    }

    const mimeValid = selected.type
      ? ALLOWED_MIME_TYPES.has(selected.type.toLowerCase())
      : ALLOWED_EXT_REGEX.test(selected.name);
    const extValid = ALLOWED_EXT_REGEX.test(selected.name);

    if (!mimeValid || !extValid) {
      setPhotoError(
        "Format foto tidak didukung. Gunakan file gambar JPG, JPEG, atau PNG."
      );
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setFileInputKey((k) => k + 1);
      return;
    }

    if (selected.size > MAX_PHOTO_SIZE_BYTES) {
      setPhotoError("Ukuran foto melebihi batas maksimal 10 MB.");
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setFileInputKey((k) => k + 1);
      return;
    }

    setPhotoFile(selected);
    setPhotoPreviewUrl(URL.createObjectURL(selected));
  }

  function validateInputs(): boolean {
    let valid = true;
    const trimmedLoc = reportedLocation.trim();
    const trimmedDesc = description.trim();

    setLocationError(null);
    setDescriptionError(null);

    if (trimmedLoc.length < 2 || trimmedLoc.length > 255) {
      setLocationError(
        "Lokasi saat ini wajib diisi secara manual (2 hingga 255 karakter)."
      );
      valid = false;
    }

    if (reportType === "incident" && trimmedDesc.length < 3) {
      setDescriptionError(
        "Penjelasan kendala wajib diisi minimal 3 karakter agar perusahaan dapat memahami situasinya."
      );
      valid = false;
    } else if (trimmedDesc.length > 2000) {
      setDescriptionError("Catatan laporan maksimal 2.000 karakter.");
      valid = false;
    }

    if (photoError) {
      valid = false;
    }

    return valid;
  }

  async function executeSubmit() {
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!validateInputs()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitDriverTripReport(trip.id, {
        report_type: reportType,
        reported_location: reportedLocation.trim(),
        description: description.trim() || undefined,
        photo: photoFile,
      });

      if (!res.ok) {
        setSubmitError(res.message);
        return;
      }

      const successMsg =
        reportType === "departure"
          ? "Laporan keberangkatan terkirim. Status perjalanan kini Dalam Perjalanan."
          : reportType === "arrival"
          ? "Laporan kedatangan terkirim. Perjalanan telah ditandai Selesai."
          : reportType === "incident"
          ? "Laporan kendala perjalanan berhasil dikirim ke perusahaan."
          : "Pembaruan perkembangan perjalanan berhasil dicatat.";

      setSubmitSuccess(successMsg);
      setReportedLocation("");
      setDescription("");
      setPhotoFile(null);
      setPhotoPreviewUrl(null);
      setPhotoError(null);
      setConfirmArrival(false);
      setFileInputKey((k) => k + 1);

      onReportSubmitted({
        trip: res.data.trip,
        reports: res.data.reports,
        message: successMsg,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!validateInputs()) {
      return;
    }

    if (reportType === "arrival" && !confirmArrival) {
      setConfirmArrival(true);
      return;
    }

    void executeSubmit();
  }

  return (
    <form
      onSubmit={handleFormSubmit}
      noValidate
      className="space-y-4 rounded-[6px] border border-[#18324B]/20 bg-[#F4F1E8]/75 p-4 sm:p-5"
    >
      <div className="border-b border-[#18324B]/12 pb-3">
        <h3 className="text-base font-bold text-[#18324B]">
          Pelaporan Perjalanan Manual
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-[#18324B]/74">
          Aplikasi tidak membaca GPS otomatis. Isi lokasi saat ini secara manual ketika kendaraan berhenti di tempat yang aman; waktu laporan dicatat oleh server.
        </p>
      </div>

      {submitError && (
        <ConsoleAlert tone="error" title="Laporan Gagal Dikirim">
          {submitError}
        </ConsoleAlert>
      )}
      {submitSuccess && (
        <ConsoleAlert tone="success" title="Laporan Terkirim">
          {submitSuccess}
        </ConsoleAlert>
      )}

      {/* Report Action Selector */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-[#18324B]">
          Pilih Jenis Laporan
        </p>

        <div
          className={`grid gap-2.5 ${
            availableTypes.length === 1
              ? "grid-cols-1"
              : "grid-cols-1 sm:grid-cols-3"
          }`}
        >
          {availableTypes.map((type) => {
            const meta = DRIVER_REPORT_TYPE_META[type];
            const isSelected = reportType === type;
            const Icon =
              type === "departure"
                ? PlayCircle
                : type === "incident"
                ? AlertTriangle
                : type === "arrival"
                ? CheckCircle2
                : Navigation;

            return (
              <button
                key={type}
                type="button"
                onClick={() => handleSelectType(type)}
                disabled={isSubmitting}
                className={`flex min-h-12 cursor-pointer items-start gap-2.5 rounded-[6px] border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] disabled:opacity-60 ${
                  isSelected
                    ? type === "incident"
                      ? "border-[#8C3318] bg-[#8C3318] text-[#FBF9F4]"
                      : "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                    : "border-[#18324B]/22 bg-[#FBF9F4] text-[#18324B] hover:bg-[#ECE7DA]"
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    isSelected
                      ? type === "incident"
                        ? "text-[#FBF9F4]"
                        : "text-[#C8754D]"
                      : type === "incident"
                      ? "text-[#8C3318]"
                      : "text-[#18324B]/70"
                  }`}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-bold leading-snug">
                    {meta.actionLabel}
                  </span>
                  <span
                    className={`mt-0.5 block text-[11px] leading-snug ${
                      isSelected ? "text-[#F4F1E8]/80" : "text-[#18324B]/65"
                    }`}
                  >
                    {meta.shortLabel}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <p className="rounded-[4px] border border-[#18324B]/14 bg-[#FBF9F4] px-3 py-2 text-xs text-[#18324B]/80">
          {activeMeta.description}
        </p>
      </div>

      {/* Location Input */}
      <div>
        <label
          htmlFor="driver-report-location"
          className="mb-1.5 block text-xs font-semibold text-[#18324B]"
        >
          Lokasi Saat Ini (Isi Manual){" "}
          <span className="text-[#8C3318]">*</span>
        </label>
        <input
          id="driver-report-location"
          type="text"
          value={reportedLocation}
          disabled={isSubmitting}
          onChange={(e) => {
            setReportedLocation(e.target.value);
            if (locationError) setLocationError(null);
          }}
          placeholder={activeMeta.locationPlaceholder}
          aria-invalid={Boolean(locationError)}
          className={`${consoleInputClass} min-h-11 ${
            locationError ? "border-[#8C3318]" : ""
          }`}
        />
        {locationError ? (
          <p role="alert" className="mt-1 text-xs font-medium text-[#7C2D12]">
            {locationError}
          </p>
        ) : (
          <p className="mt-1 text-[11px] text-[#18324B]/62">
            Tuliskan nama gerbang tol, rest area, kota, atau alamat lokasi saat kendaraan berhenti (2–255 karakter).
          </p>
        )}
      </div>

      {/* Description / Incident Detail */}
      <div>
        <label
          htmlFor="driver-report-description"
          className="mb-1.5 block text-xs font-semibold text-[#18324B]"
        >
          {activeMeta.notesLabel}{" "}
          {activeMeta.notesRequired && (
            <span className="text-[#8C3318]">* (Wajib)</span>
          )}
        </label>
        <textarea
          id="driver-report-description"
          rows={reportType === "incident" ? 3 : 2}
          value={description}
          disabled={isSubmitting}
          onChange={(e) => {
            setDescription(e.target.value);
            if (descriptionError) setDescriptionError(null);
          }}
          placeholder={activeMeta.notesPlaceholder}
          aria-invalid={Boolean(descriptionError)}
          className={`${consoleInputClass} ${
            descriptionError ? "border-[#8C3318]" : ""
          }`}
        />
        {descriptionError ? (
          <p role="alert" className="mt-1 text-xs font-medium text-[#7C2D12]">
            {descriptionError}
          </p>
        ) : activeMeta.notesRequired ? (
          <p className="mt-1 text-[11px] text-[#7C2D12]">
            Laporan kendala akan langsung dikirim sebagai pemberitahuan ke perusahaan pengelola.
          </p>
        ) : null}
      </div>

      {/* Photo Evidence Upload */}
      <div className="space-y-2 rounded-[6px] border border-[#18324B]/14 bg-[#FBF9F4] p-3.5">
        <div className="flex items-start gap-2">
          <Camera
            className="mt-0.5 h-4 w-4 shrink-0 text-[#C8754D]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <div>
            <label
              htmlFor="driver-report-photo"
              className="block text-xs font-semibold text-[#18324B]"
            >
              Foto Bukti Lapangan (Opsional)
            </label>
            <p className="mt-0.5 text-[11px] text-[#18324B]/68">
              Lampirkan foto kondisi muatan, dokumen serah terima, atau kendala bila diperlukan. Hanya gambar JPG, JPEG, atau PNG dengan ukuran maksimal 10 MB.
            </p>
          </div>
        </div>

        <input
          id="driver-report-photo"
          key={fileInputKey}
          type="file"
          disabled={isSubmitting}
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          onChange={handlePhotoChange}
          className="block min-h-11 w-full cursor-pointer rounded-[4px] border border-[#18324B]/16 bg-[#F4F1E8] px-2.5 py-2 text-xs text-[#18324B] file:mr-3 file:cursor-pointer file:rounded-[4px] file:border file:border-[#18324B]/24 file:bg-[#FBF9F4] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#18324B] hover:file:bg-[#ECE7DA]"
        />

        {photoError && (
          <p role="alert" className="text-xs font-medium text-[#7C2D12]">
            {photoError}
          </p>
        )}

        {photoFile && photoPreviewUrl && (
          <div className="mt-2 space-y-2 rounded-[4px] border border-[#18324B]/16 bg-[#F4F1E8] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="truncate font-semibold text-[#18324B]">
                  {photoFile.name}
                </p>
                <p className="font-mono text-[11px] text-[#18324B]/65">
                  {(photoFile.size / (1024 * 1024) >= 1
                    ? `${(photoFile.size / (1024 * 1024)).toFixed(2)} MB`
                    : `${Math.max(1, Math.round(photoFile.size / 1024))} KB`)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearPhoto}
                disabled={isSubmitting}
                className={`${consoleSecondaryBtnClass} min-h-11 px-3 sm:min-h-9`}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>Hapus Foto</span>
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoPreviewUrl}
              alt="Pratinjau foto bukti laporan sebelum dikirim"
              className="max-h-48 w-auto rounded-[4px] border border-[#18324B]/18 object-contain"
            />
          </div>
        )}
      </div>

      {/* Confirmation Banner for Irreversible Arrival */}
      {confirmArrival && (
        <div
          role="alert"
          className="rounded-[6px] border border-[#C8754D]/65 bg-[#C8754D]/14 p-3.5 text-xs text-[#18324B]"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-[#9A4B28]"
              strokeWidth={1.8}
            />
            <div>
              <p className="font-bold">Konfirmasi Kedatangan di Tujuan</p>
              <p className="mt-1 leading-relaxed text-[#18324B]/82">
                Setelah laporan kedatangan dikirim, status perjalanan akan berubah menjadi{" "}
                <span className="font-semibold">Selesai</span> dan tidak dapat menerima laporan baru lagi.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Submit Controls */}
      <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
        {confirmArrival ? (
          <>
            <button
              type="button"
              onClick={() => setConfirmArrival(false)}
              disabled={isSubmitting}
              className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              {isSubmitting ? "Mengirim Laporan..." : "Ya, Laporkan Kedatangan"}
            </button>
          </>
        ) : (
          <button
            type="submit"
            disabled={isSubmitting}
            className={`${
              reportType === "incident"
                ? consoleDangerBtnClass
                : reportType === "arrival"
                ? consoleAccentBtnClass
                : consolePrimaryBtnClass
            } min-h-11 w-full sm:min-h-10 sm:w-auto`}
          >
            {isSubmitting ? "Mengirim Laporan..." : activeMeta.actionLabel}
          </button>
        )}
      </div>
    </form>
  );
}
