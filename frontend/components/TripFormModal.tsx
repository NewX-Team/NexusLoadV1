"use client";

import { useState, type FormEvent } from "react";
import type { VehicleRecord } from "@/lib/api/vehicles";
import type { DriverRecord } from "@/lib/api/drivers";
import {
  createCompanyTrip,
  updateCompanyTrip,
  type TripRecord,
} from "@/lib/api/trips";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";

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
    if (Number.isNaN(dep.getTime()) || Number.isNaN(arr.getTime()) || arr <= dep) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {mode === "create"
                ? "Buat Rencana Perjalanan (Draft)"
                : "Edit Draft Perjalanan"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Rencana perjalanan awal disimpan sebagai <code className="font-mono">draft</code>{" "}
              dan baru dapat dilihat pengemudi setelah dipublikasikan menjadi{" "}
              <code className="font-mono">scheduled</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
            aria-label="Tutup modal"
          >
            ✕
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-vehicle"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Kendaraan Armada <span className="text-rose-600">*</span>
              </label>
              <select
                id="trip-vehicle"
                required
                disabled={isSubmitting}
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                <option value="">-- Pilih Kendaraan --</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number} — {v.vehicle_type} ({v.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="trip-driver"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Pengemudi (Opsional saat Draft)
              </label>
              <select
                id="trip-driver"
                disabled={isSubmitting || !isCompanyVerified}
                value={driverUserId}
                onChange={(e) => setDriverUserId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                <option value="">Belum ditugaskan</option>
                {drivers.map((d) => (
                  <option key={d.user_id} value={d.user_id}>
                    {d.full_name} ({d.license_number})
                  </option>
                ))}
              </select>
              {!isCompanyVerified && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                  Penugasan driver hanya tersedia setelah perusahaan verified.
                </p>
              )}
            </div>
          </div>

          {selectedVehicle && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">
                  Kapasitas Maks. Armada:{" "}
                </span>
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedVehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
                  {selectedVehicle.max_volume_m3.toLocaleString("id-ID")} m³
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Inspeksi:
                </span>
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
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Lokasi Asal <span className="text-rose-600">*</span>
              </label>
              <input
                id="trip-origin"
                type="text"
                required
                disabled={isSubmitting}
                value={originLocation}
                onChange={(e) => setOriginLocation(e.target.value)}
                placeholder="Jakarta"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="trip-destination"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Lokasi Tujuan <span className="text-rose-600">*</span>
              </label>
              <input
                id="trip-destination"
                type="text"
                required
                disabled={isSubmitting}
                value={destinationLocation}
                onChange={(e) => setDestinationLocation(e.target.value)}
                placeholder="Surabaya"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-origin-addr"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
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
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="trip-dest-addr"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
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
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-departure"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Jadwal Keberangkatan <span className="text-rose-600">*</span>
              </label>
              <input
                id="trip-departure"
                type="datetime-local"
                required
                disabled={isSubmitting}
                value={plannedDeparture}
                onChange={(e) => setPlannedDeparture(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="trip-arrival"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Estimasi Kedatangan <span className="text-rose-600">*</span>
              </label>
              <input
                id="trip-arrival"
                type="datetime-local"
                required
                disabled={isSubmitting}
                value={plannedArrival}
                onChange={(e) => setPlannedArrival(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="trip-weight"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Kapasitas Berat Ditawarkan (kg){" "}
                <span className="text-rose-600">*</span>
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
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="trip-volume"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Kapasitas Volume Ditawarkan (m³){" "}
                <span className="text-rose-600">*</span>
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
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          {selectedVehicle && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Catatan: Selisih kapasitas terhadap batas armada (
              {Math.max(
                0,
                selectedVehicle.max_weight_kg - (Number(offeredWeightKg) || 0)
              ).toLocaleString("id-ID")}{" "}
              kg) hanya dihitung dari spesifikasi kendaraan, belum
              memperhitungkan ruang booking eksternal.
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-zinc-100 pt-4 sm:flex-row sm:justify-end dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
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
