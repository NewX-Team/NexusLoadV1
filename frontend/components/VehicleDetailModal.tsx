"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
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
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
  consoleSelectClass,
} from "@/components/ConsolePrimitives";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9A4B28]">
              Detail Kendaraan
            </p>
            <h2 className="mt-1 font-mono text-xl font-bold text-[#18324B]">
              {vehicle.plate_number}
            </h2>
            <p className="text-sm text-[#18324B]/72">{vehicle.vehicle_type}</p>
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/65">
                Status Operasional
              </p>
              <div className="mt-2">
                <OperationalStatusBadge status={vehicle.status} />
              </div>
            </div>

            <div className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/65">
                Status Inspeksi (Terpisah)
              </p>
              <div className="mt-2">
                <InspectionStatusBadge status={vehicle.inspection_status} />
              </div>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-4 rounded-[6px] border border-[#18324B]/14 bg-[#F4F1E8]/80 p-4">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Kapasitas Maks. Berat
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {vehicle.max_weight_kg.toLocaleString("id-ID")} kg
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Kapasitas Maks. Volume
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {vehicle.max_volume_m3.toLocaleString("id-ID")} m³
              </dd>
            </div>
          </dl>

          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-[#18324B]/65">
              Jenis Barang yang Dapat Diangkut
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {vehicle.allowed_cargo_types.length > 0 ? (
                vehicle.allowed_cargo_types.map((cargo) => (
                  <span
                    key={cargo}
                    className="rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA]/75 px-2.5 py-1 text-xs font-medium text-[#18324B]"
                  >
                    {cargo}
                  </span>
                ))
              ) : (
                <span className="text-xs text-[#18324B]/55">
                  Belum ada kategori barang yang dipilih.
                </span>
              )}
            </div>
          </div>

          <div className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/35 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                Ringkasan Inspeksi Resmi (Read-Only)
              </p>
              <span className="font-mono text-[11px] text-[#18324B]/62">
                {inspections.length} riwayat
              </span>
            </div>

            {inspections.length === 0 ? (
              <p className="mt-2 text-xs text-[#18324B]/65">
                Belum ada catatan inspeksi resmi dari Super Admin.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#18324B]">
                    {new Date(
                      `${inspections[0].inspection_date}T00:00:00`
                    ).toLocaleDateString("id-ID", { dateStyle: "medium" })}
                  </span>
                  <InspectionStatusBadge
                    status={inspections[0].condition_status}
                  />
                  <span className="text-[#18324B]/65">
                    · Inspektur: {inspections[0].inspected_by_username || "-"}
                  </span>
                </div>
                {inspections[0].findings && (
                  <p className="text-[#18324B]/85">
                    <strong>Temuan:</strong> {inspections[0].findings}
                  </p>
                )}
                {inspections[0].recommended_action && (
                  <p className="text-[#18324B]/85">
                    <strong>Tindakan:</strong>{" "}
                    {inspections[0].recommended_action}
                  </p>
                )}
                {inspections[0].next_inspection_date && (
                  <p className="text-[#18324B]/68">
                    Jadwal inspeksi berikutnya:{" "}
                    {new Date(
                      `${inspections[0].next_inspection_date}T00:00:00`
                    ).toLocaleDateString("id-ID", { dateStyle: "medium" })}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-4">
            <label
              htmlFor="vehicle-status-select"
              className="block text-sm font-semibold text-[#18324B]"
            >
              Ubah Status Operasional
            </label>
            <p className="mt-1 text-xs text-[#18324B]/70">
              Status inspeksi tidak dapat diubah langsung dari menu perusahaan.
              Kendaraan berstatus <code className="font-mono">retired</code> tidak
              dapat diaktifkan kembali.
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

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select
                id="vehicle-status-select"
                disabled={isUpdatingStatus || vehicle.status === "retired"}
                value={selectedStatus}
                onChange={(e) =>
                  setSelectedStatus(e.target.value as VehicleOperationalStatus)
                }
                className={`${consoleSelectClass} flex-1`}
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
                className={consolePrimaryBtnClass}
              >
                {isUpdatingStatus ? "Menyimpan..." : "Terapkan Status"}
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
              onClick={() => onEdit(vehicle)}
              className={consoleAccentBtnClass}
            >
              Edit Spesifikasi Kendaraan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
