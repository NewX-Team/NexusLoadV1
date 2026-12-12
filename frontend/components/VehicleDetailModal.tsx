"use client";

import { useEffect, useState } from "react";
import {
  fetchVehicleById,
  updateVehicleStatus,
  type VehicleInspectionRecord,
  type VehicleOperationalStatus,
  type VehicleRecord,
} from "@/lib/api/vehicles";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";

interface VehicleDetailModalProps {
  vehicleId: string;
  initialVehicle: VehicleRecord;
  onClose: () => void;
  onEdit: (vehicle: VehicleRecord) => void;
  onStatusUpdated: (updated: VehicleRecord) => void;
}

const STATUS_OPTIONS: { value: VehicleOperationalStatus; label: string }[] = [
  { value: "active", label: "Aktif (active)" },
  { value: "in_maintenance", label: "Dalam Perawatan (in_maintenance)" },
  { value: "inactive", label: "Nonaktif (inactive)" },
  { value: "retired", label: "Pensiun / Tidak Dipakai Lagi (retired)" },
];

export function VehicleDetailModal({
  vehicleId,
  initialVehicle,
  onClose,
  onEdit,
  onStatusUpdated,
}: VehicleDetailModalProps) {
  const [vehicle, setVehicle] = useState<VehicleRecord>(initialVehicle);
  const [inspections, setInspections] = useState<VehicleInspectionRecord[]>([]);
  const [selectedStatus, setSelectedStatus] =
    useState<VehicleOperationalStatus>(initialVehicle.status);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchVehicleById(vehicleId, controller.signal).then((result) => {
      if (!active || controller.signal.aborted || !result.ok) {
        return;
      }
      setVehicle(result.data.vehicle);
      setInspections(result.data.inspections ?? []);
      setSelectedStatus(result.data.vehicle.status);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [vehicleId]);

  async function handleStatusSave() {
    setIsUpdatingStatus(true);
    setStatusError(null);
    setStatusMessage(null);

    const result = await updateVehicleStatus(vehicle.id, selectedStatus);
    if (!result.ok) {
      setIsUpdatingStatus(false);
      setStatusError(result.message);
      setSelectedStatus(vehicle.status);
      return;
    }

    setIsUpdatingStatus(false);
    setVehicle(result.data.vehicle);
    setSelectedStatus(result.data.vehicle.status);
    setStatusMessage("Status operasional kendaraan berhasil diperbarui.");
    onStatusUpdated(result.data.vehicle);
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
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Detail Kendaraan
            </p>
            <h2 className="mt-1 font-mono text-xl font-bold text-zinc-950 dark:text-zinc-50">
              {vehicle.plate_number}
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {vehicle.vehicle_type}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            aria-label="Tutup modal"
          >
            ✕
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Status Operasional
              </p>
              <div className="mt-2">
                <OperationalStatusBadge status={vehicle.status} />
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Status Inspeksi (Terpisah)
              </p>
              <div className="mt-2">
                <InspectionStatusBadge status={vehicle.inspection_status} />
              </div>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-4 rounded-xl border border-zinc-100 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Kapasitas Maks. Berat
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {vehicle.max_weight_kg.toLocaleString("id-ID")} kg
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Kapasitas Maks. Volume
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {vehicle.max_volume_m3.toLocaleString("id-ID")} m³
              </dd>
            </div>
          </dl>

          <div>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Jenis Barang yang Dapat Diangkut
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {vehicle.allowed_cargo_types.length > 0 ? (
                vehicle.allowed_cargo_types.map((cargo) => (
                  <span
                    key={cargo}
                    className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {cargo}
                  </span>
                ))
              ) : (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Belum ada kategori barang yang dipilih.
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Ringkasan Inspeksi Resmi (Read-Only)
              </p>
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {inspections.length} riwayat
              </span>
            </div>

            {inspections.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                Belum ada catatan inspeksi resmi dari Super Admin.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {new Date(
                      `${inspections[0].inspection_date}T00:00:00`
                    ).toLocaleDateString("id-ID", { dateStyle: "medium" })}
                  </span>
                  <InspectionStatusBadge
                    status={inspections[0].condition_status}
                  />
                  <span className="text-zinc-500 dark:text-zinc-400">
                    · Inspektur: {inspections[0].inspected_by_username || "-"}
                  </span>
                </div>
                {inspections[0].findings && (
                  <p className="text-zinc-700 dark:text-zinc-300">
                    <strong>Temuan:</strong> {inspections[0].findings}
                  </p>
                )}
                {inspections[0].recommended_action && (
                  <p className="text-zinc-700 dark:text-zinc-300">
                    <strong>Tindakan:</strong>{" "}
                    {inspections[0].recommended_action}
                  </p>
                )}
                {inspections[0].next_inspection_date && (
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Jadwal inspeksi berikutnya:{" "}
                    {new Date(
                      `${inspections[0].next_inspection_date}T00:00:00`
                    ).toLocaleDateString("id-ID", { dateStyle: "medium" })}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <label
              htmlFor="vehicle-status-select"
              className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100"
            >
              Ubah Status Operasional
            </label>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Status inspeksi tidak dapat diubah langsung dari menu perusahaan.
              Kendaraan berstatus <code className="font-mono">retired</code> tidak
              dapat diaktifkan kembali.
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

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select
                id="vehicle-status-select"
                disabled={isUpdatingStatus || vehicle.status === "retired"}
                value={selectedStatus}
                onChange={(e) =>
                  setSelectedStatus(e.target.value as VehicleOperationalStatus)
                }
                className="flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={
                  isUpdatingStatus ||
                  selectedStatus === vehicle.status ||
                  vehicle.status === "retired"
                }
                onClick={handleStatusSave}
                className="cursor-pointer rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                {isUpdatingStatus ? "Menyimpan..." : "Terapkan Status"}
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
              onClick={() => onEdit(vehicle)}
              className="cursor-pointer rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Edit Spesifikasi Kendaraan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
