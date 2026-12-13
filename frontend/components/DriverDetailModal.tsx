"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import {
  fetchDriverById,
  formatLicenseTypeLabel,
  updateDriverStatus,
  type DriverRecord,
} from "@/lib/api/drivers";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface DriverDetailModalProps {
  driverId: string;
  initialDriver: DriverRecord;
  onClose: () => void;
  onEdit: (driver: DriverRecord) => void;
  onStatusUpdated: (driver: DriverRecord) => void;
}

export function DriverDetailModal({
  driverId,
  initialDriver,
  onClose,
  onEdit,
  onStatusUpdated,
}: DriverDetailModalProps) {
  const [driver, setDriver] = useState<DriverRecord>(initialDriver);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchDriverById(driverId, controller.signal).then((res) => {
      if (!active || controller.signal.aborted || !res.ok) return;
      setDriver(res.data.driver);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [driverId]);

  async function handleToggleStatus() {
    const nextStatus = driver.is_active ? "inactive" : "active";
    setIsUpdatingStatus(true);
    setStatusError(null);
    setStatusMessage(null);

    const res = await updateDriverStatus(driver.id, nextStatus);
    if (!res.ok) {
      setIsUpdatingStatus(false);
      setStatusError(res.message);
      return;
    }

    setIsUpdatingStatus(false);
    setDriver(res.data.driver);
    setStatusMessage(
      res.data.driver.is_active
        ? "Akun pengemudi berhasil diaktifkan."
        : "Akun pengemudi berhasil dinonaktifkan."
    );
    onStatusUpdated(res.data.driver);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex rounded-[4px] border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  driver.is_active
                    ? "border-[#18324B]/35 bg-[#18324B] text-[#F4F1E8]"
                    : "border-[#18324B]/22 bg-[#ECE7DA] text-[#18324B]/75"
                }`}
              >
                {driver.is_active ? "Akun Aktif" : "Akun Nonaktif"}
              </span>
            </div>
            <h2 className="mt-2 text-xl font-bold text-[#18324B]">
              {driver.full_name}
            </h2>
            <p className="font-mono text-xs text-[#18324B]/68">
              @{driver.username} · {driver.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <dl className="grid grid-cols-1 gap-4 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Nomor Telepon
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {driver.phone_number}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Nomor SIM
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {driver.license_number}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Jenis SIM
              </dt>
              <dd className="mt-1 text-sm font-medium text-[#18324B]">
                {formatLicenseTypeLabel(driver.license_type)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Tanggal Kedaluwarsa SIM
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {driver.license_expires_at}
              </dd>
            </div>
          </dl>

          <div className="rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-4">
            <h3 className="text-sm font-semibold text-[#18324B]">
              Status Akun Login Pengemudi
            </h3>
            <p className="mt-1 text-xs text-[#18324B]/70">
              Pengemudi dengan status nonaktif tidak dapat masuk melalui halaman
              login maupun mengakses sesi aktif.
            </p>

            {statusError && (
              <ConsoleAlert tone="error" className="mt-3 text-xs">
                {statusError}
              </ConsoleAlert>
            )}

            {statusMessage && (
              <ConsoleAlert tone="success" className="mt-3 text-xs">
                {statusMessage}
              </ConsoleAlert>
            )}

            <div className="mt-3">
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => void handleToggleStatus()}
                className={
                  driver.is_active
                    ? consoleDangerBtnClass
                    : consolePrimaryBtnClass
                }
              >
                {isUpdatingStatus
                  ? "Memproses..."
                  : driver.is_active
                    ? "Nonaktifkan Akun Driver"
                    : "Aktifkan Kembali Akun Driver"}
              </button>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-[#18324B]/14 pt-4 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={onClose}
              className={consoleSecondaryBtnClass}
            >
              Tutup
            </button>

            <button
              type="button"
              onClick={() => onEdit(driver)}
              className={consoleAccentBtnClass}
            >
              Edit Profil Driver
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
