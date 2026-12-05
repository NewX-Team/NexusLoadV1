"use client";

import { useEffect, useState } from "react";
import {
  fetchDriverById,
  formatLicenseTypeLabel,
  updateDriverStatus,
  type DriverRecord,
} from "@/lib/api/drivers";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  driver.is_active
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
                    : "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700"
                }`}
              >
                {driver.is_active ? "Akun Aktif" : "Akun Nonaktif"}
              </span>
            </div>
            <h2 className="mt-2 text-xl font-bold text-zinc-950 dark:text-zinc-50">
              {driver.full_name}
            </h2>
            <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
              @{driver.username} • {driver.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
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
                Nomor Telepon
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {driver.phone_number}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Nomor SIM
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {driver.license_number}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Jenis SIM
              </dt>
              <dd className="mt-1 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {formatLicenseTypeLabel(driver.license_type)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Tanggal Kedaluwarsa SIM
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {driver.license_expires_at}
              </dd>
            </div>
          </dl>

          <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Status Akun Login Pengemudi
            </h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Pengemudi dengan status nonaktif tidak dapat masuk melalui halaman
              login maupun mengakses sesi aktif.
            </p>

            {statusError && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {statusError}
              </div>
            )}

            {statusMessage && (
              <div
                role="status"
                className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {statusMessage}
              </div>
            )}

            <div className="mt-3">
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => void handleToggleStatus()}
                className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold transition disabled:opacity-60 ${
                  driver.is_active
                    ? "border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                    : "bg-emerald-600 text-white hover:bg-emerald-700"
                }`}
              >
                {isUpdatingStatus
                  ? "Memproses..."
                  : driver.is_active
                    ? "Nonaktifkan Akun Driver"
                    : "Aktifkan Kembali Akun Driver"}
              </button>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-zinc-100 pt-4 sm:flex-row sm:justify-between dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Tutup
            </button>

            <button
              type="button"
              onClick={() => onEdit(driver)}
              className="cursor-pointer rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Edit Profil Driver
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
