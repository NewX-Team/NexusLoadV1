"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type { VehicleRecord } from "@/lib/api/vehicles";
import type { DriverRecord } from "@/lib/api/drivers";
import {
  createCompanyTrip,
  updateCompanyTrip,
  type TripRecord,
} from "@/lib/api/trips";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";
import { AppSelect } from "@/components/AppSelect";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleInputClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface TripFormModalProps {
  mode: "create" | "edit";
  initialTrip?: TripRecord | null;
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  isCompanyVerified: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function toDatetimeLocalValue(isoString?: string | null): string {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function TripFormModal({
  mode,
  initialTrip,
  vehicles,
  drivers,
  isCompanyVerified,
  onClose,
  onSuccess,
}: TripFormModalProps) {
  const [vehicleId, setVehicleId] = useState(
    initialTrip?.vehicle_id ?? vehicles[0]?.id ?? ""
  );
  const [driverUserId, setDriverUserId] = useState(
    initialTrip?.driver_user_id ?? ""
  );
  const [originLocation, setOriginLocation] = useState(
    initialTrip?.origin_location ?? ""
  );
  const [destinationLocation, setDestinationLocation] = useState(
    initialTrip?.destination_location ?? ""
  );
  const [originAddress, setOriginAddress] = useState(
    initialTrip?.origin_address ?? ""
  );
  const [destinationAddress, setDestinationAddress] = useState(
    initialTrip?.destination_address ?? ""
  );
  const [plannedDeparture, setPlannedDeparture] = useState(
    toDatetimeLocalValue(initialTrip?.planned_departure_at)
  );
  const [plannedArrival, setPlannedArrival] = useState(
    toDatetimeLocalValue(initialTrip?.planned_arrival_at)
  );
  const [offeredWeightKg, setOfferedWeightKg] = useState(
    initialTrip ? String(initialTrip.offered_weight_kg) : ""
  );
  const [offeredVolumeM3, setOfferedVolumeM3] = useState(
    initialTrip ? String(initialTrip.offered_volume_m3) : ""
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedVehicle = vehicles.find((v) => v.id === vehicleId) ?? null;

  function validateForm(): string | null {
    if (!vehicleId) return "Pilih kendaraan terlebih dahulu.";
    if (originLocation.trim().length < 2) {
      return "Lokasi asal minimal 2 karakter.";
    }
    if (destinationLocation.trim().length < 2) {
      return "Lokasi tujuan minimal 2 karakter.";
    }
    if (!plannedDeparture || !plannedArrival) {
      return "Jadwal keberangkatan dan estimasi kedatangan wajib diisi.";
    }

    const dep = new Date(plannedDeparture);
    const arr = new Date(plannedArrival);
    if (
      Number.isNaN(dep.getTime()) ||
      Number.isNaN(arr.getTime()) ||
      arr <= dep
    ) {
      return "Estimasi kedatangan harus lebih lambat daripada jadwal keberangkatan.";
    }

    const weight = Number(offeredWeightKg);
    const volume = Number(offeredVolumeM3);
    if (!Number.isFinite(weight) || weight < 0) {
      return "Kapasitas berat yang ditawarkan harus bernilai >= 0.";
    }
    if (!Number.isFinite(volume) || volume < 0) {
      return "Kapasitas volume yang ditawarkan harus bernilai >= 0.";
    }

    if (selectedVehicle) {
      if (weight > selectedVehicle.max_weight_kg) {
        return `Kapasitas berat tidak boleh melebihi batas kendaraan (${selectedVehicle.max_weight_kg} kg).`;
      }
      if (volume > selectedVehicle.max_volume_m3) {
        return `Kapasitas volume tidak boleh melebihi batas kendaraan (${selectedVehicle.max_volume_m3} m³).`;
      }
    }

    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);

    const payload = {
      vehicle_id: vehicleId,
      driver_user_id: driverUserId || null,
      origin_location: originLocation.trim(),
      destination_location: destinationLocation.trim(),
      origin_address: originAddress.trim() || null,
      destination_address: destinationAddress.trim() || null,
      planned_departure_at: new Date(plannedDeparture).toISOString(),
      planned_arrival_at: new Date(plannedArrival).toISOString(),
      offered_weight_kg: Number(offeredWeightKg),
      offered_volume_m3: Number(offeredVolumeM3),
    };

    const result =
      mode === "create"
        ? await createCompanyTrip(payload)
        : await updateCompanyTrip(initialTrip!.id, payload);

    if (!result.ok) {
      setIsSubmitting(false);
      setErrorMessage(result.message);
      return;
    }

    setIsSubmitting(false);
    onSuccess();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9A4B28]">
              Perencanaan Rute Perjalanan
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#18324B]">
              {mode === "create"
                ? "Buat Rencana Perjalanan (Draft)"
                : "Edit Draft Perjalanan"}
            </h2>
            <p className="mt-1 text-xs text-[#18324B]/70">
              Rencana perjalanan awal disimpan sebagai{" "}
              <code className="font-mono">draft</code> dan baru dapat dilihat
              pengemudi setelah dipublikasikan menjadi{" "}
              <code className="font-mono">scheduled</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        {errorMessage && (
          <ConsoleAlert tone="error" className="mt-4">
            {errorMessage}
          </ConsoleAlert>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-vehicle"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kendaraan Armada <span className="text-[#8C3318]">*</span>
              </label>
              <AppSelect
                id="trip-vehicle"
                disabled={isSubmitting}
                value={vehicleId}
                onChange={(val) => setVehicleId(val)}
                searchable
                searchPlaceholder="Cari plat nomor atau jenis kendaraan..."
                emptyMessage="Kendaraan tidak ditemukan."
                placeholder="-- Pilih Kendaraan --"
                options={[
                  {
                    value: "",
                    label: "Pilih Kendaraan",
                    description: "Wajib pilih armada yang terdaftar",
                  },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: `${v.plate_number} — ${v.vehicle_type}`,
                    description: `Status: ${v.status}`,
                    keywords: `${v.plate_number} ${v.vehicle_type} ${v.status}`,
                  })),
                ]}
                className="mt-1.5"
                minMenuWidth={280}
              />
            </div>

            <div>
              <label
                htmlFor="trip-driver"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Pengemudi (Opsional saat Draft)
              </label>
              <AppSelect
                id="trip-driver"
                disabled={isSubmitting || !isCompanyVerified}
                value={driverUserId}
                onChange={(val) => setDriverUserId(val)}
                searchable
                searchPlaceholder="Cari nama atau nomor SIM pengemudi..."
                emptyMessage="Pengemudi tidak ditemukan."
                placeholder="Belum ditugaskan"
                options={[
                  {
                    value: "",
                    label: "Belum ditugaskan",
                    description: "Dapat ditugaskan sebelum keberangkatan",
                  },
                  ...drivers.map((d) => ({
                    value: d.user_id,
                    label: d.full_name,
                    description: `SIM: ${d.license_number}`,
                    keywords: `${d.full_name} ${d.license_number}`,
                  })),
                ]}
                className="mt-1.5"
                minMenuWidth={280}
              />
              {!isCompanyVerified && (
                <p className="mt-1 text-[11px] font-medium text-[#9A4B28]">
                  Penugasan driver hanya tersedia setelah perusahaan verified.
                </p>
              )}
            </div>
          </div>

          {selectedVehicle && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 px-4 py-3 text-xs">
              <div>
                <span className="text-[#18324B]/68">
                  Kapasitas Maks. Armada:{" "}
                </span>
                <span className="font-mono font-semibold text-[#18324B]">
                  {selectedVehicle.max_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                  {selectedVehicle.max_volume_m3.toLocaleString("id-ID")} m³
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[#18324B]/68">Inspeksi:</span>
                <InspectionStatusBadge
                  status={selectedVehicle.inspection_status}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-origin"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Lokasi Asal <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="trip-origin"
                type="text"
                required
                disabled={isSubmitting}
                value={originLocation}
                onChange={(e) => setOriginLocation(e.target.value)}
                placeholder="Jakarta"
                className={`${consoleInputClass} mt-1.5`}
              />
            </div>

            <div>
              <label
                htmlFor="trip-destination"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Lokasi Tujuan <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="trip-destination"
                type="text"
                required
                disabled={isSubmitting}
                value={destinationLocation}
                onChange={(e) => setDestinationLocation(e.target.value)}
                placeholder="Surabaya"
                className={`${consoleInputClass} mt-1.5`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-origin-addr"
                className="block text-xs font-medium text-[#18324B]/78"
              >
                Alamat Asal (Opsional)
              </label>
              <input
                id="trip-origin-addr"
                type="text"
                disabled={isSubmitting}
                value={originAddress}
                onChange={(e) => setOriginAddress(e.target.value)}
                placeholder="Gudang Pelabuhan Tanjung Priok"
                className={`${consoleInputClass} mt-1.5`}
              />
            </div>

            <div>
              <label
                htmlFor="trip-dest-addr"
                className="block text-xs font-medium text-[#18324B]/78"
              >
                Alamat Tujuan (Opsional)
              </label>
              <input
                id="trip-dest-addr"
                type="text"
                disabled={isSubmitting}
                value={destinationAddress}
                onChange={(e) => setDestinationAddress(e.target.value)}
                placeholder="Kawasan Industri Rungkut"
                className={`${consoleInputClass} mt-1.5`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-departure"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Jadwal Keberangkatan <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="trip-departure"
                type="datetime-local"
                required
                disabled={isSubmitting}
                value={plannedDeparture}
                onChange={(e) => setPlannedDeparture(e.target.value)}
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="trip-arrival"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Estimasi Kedatangan <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="trip-arrival"
                type="datetime-local"
                required
                disabled={isSubmitting}
                value={plannedArrival}
                onChange={(e) => setPlannedArrival(e.target.value)}
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-weight"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kapasitas Berat Ditawarkan (kg){" "}
                <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="trip-weight"
                type="number"
                step="0.01"
                min="0"
                required
                disabled={isSubmitting}
                value={offeredWeightKg}
                onChange={(e) => setOfferedWeightKg(e.target.value)}
                placeholder="3000"
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="trip-volume"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kapasitas Volume Ditawarkan (m³){" "}
                <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="trip-volume"
                type="number"
                step="0.001"
                min="0"
                required
                disabled={isSubmitting}
                value={offeredVolumeM3}
                onChange={(e) => setOfferedVolumeM3(e.target.value)}
                placeholder="12.5"
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>
          </div>

          {selectedVehicle && (
            <p className="text-xs text-[#18324B]/68">
              Catatan: Selisih kapasitas terhadap batas armada (
              {Math.max(
                0,
                selectedVehicle.max_weight_kg - (Number(offeredWeightKg) || 0)
              ).toLocaleString("id-ID")}{" "}
              kg) hanya dihitung dari spesifikasi kendaraan, belum
              memperhitungkan ruang booking eksternal.
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-[#18324B]/14 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className={consoleSecondaryBtnClass}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={consoleAccentBtnClass}
            >
              {isSubmitting && (
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#FBF9F4] border-t-transparent" />
              )}
              {isSubmitting
                ? "Menyimpan..."
                : mode === "create"
                  ? "Simpan Draft Perjalanan"
                  : "Perbarui Draft"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
