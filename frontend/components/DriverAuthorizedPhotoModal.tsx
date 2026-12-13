"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { openAuthorizedDocument } from "@/lib/api/company";
import { fetchAuthorizedTripReportPhotoBlob } from "@/lib/api/trips";
import {
  ConsoleAlert,
  consolePrimaryBtnClass,
} from "@/components/ConsolePrimitives";

interface DriverAuthorizedPhotoModalProps {
  photoUrl: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
}

export function DriverAuthorizedPhotoModal({
  photoUrl,
  title,
  subtitle,
  onClose,
}: DriverAuthorizedPhotoModalProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchAuthorizedTripReportPhotoBlob(photoUrl, controller.signal).then(
      (res) => {
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setErrorMessage(res.message);
          setIsLoading(false);
          return;
        }
        setObjectUrl(res.objectUrl);
        setIsLoading(false);
      }
    );
    return () => controller.abort();
  }, [photoUrl]);

  useEffect(() => {
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleDownload() {
    const res = await openAuthorizedDocument(photoUrl, {
      download: true,
      filename: "foto-laporan-perjalanan",
    });
    if (!res.ok) {
      setErrorMessage(res.message);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="driver-photo-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] text-[#18324B] shadow-lg">
        <div className="flex items-center justify-between gap-3 border-b border-[#18324B]/15 bg-[#18324B] px-4 py-3 text-[#F4F1E8] sm:px-5">
          <div className="min-w-0">
            <h2
              id="driver-photo-modal-title"
              className="truncate text-sm font-bold"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="truncate text-xs text-[#F4F1E8]/74">{subtitle}</p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#F4F1E8]/25 px-3 py-1.5 text-xs font-semibold text-[#F4F1E8] hover:bg-[#F4F1E8]/12 sm:min-h-9"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Unduh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau foto"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[4px] border border-[#F4F1E8]/25 text-[#F4F1E8] hover:bg-[#F4F1E8]/12 sm:h-9 sm:w-9"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>
        </div>

        <div className="flex min-h-[45vh] flex-1 items-center justify-center overflow-auto bg-[#ECE7DA]/70 p-4">
          {isLoading ? (
            <div className="flex items-center gap-2.5 text-sm font-medium text-[#18324B]">
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
              <span>Memuat foto bukti dari server terotorisasi...</span>
            </div>
          ) : errorMessage ? (
            <div className="w-full max-w-md space-y-3">
              <ConsoleAlert tone="error" title="Gagal Membuka Foto">
                {errorMessage}
              </ConsoleAlert>
              <button
                type="button"
                onClick={onClose}
                className={`${consolePrimaryBtnClass} w-full`}
              >
                Tutup
              </button>
            </div>
          ) : objectUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={objectUrl}
              alt={title}
              className="max-h-[70vh] w-auto rounded-[4px] border border-[#18324B]/18 object-contain"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
