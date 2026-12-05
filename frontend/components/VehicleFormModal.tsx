"use client";

import { useState, type FormEvent } from "react";
import {
  createVehicle,
  updateVehicle,
  type VehicleRecord,
} from "@/lib/api/vehicles";

const PRESET_CARGO_TYPES = [
  "General Cargo",
  "Food & Beverage",
  "Frozen Goods",
  "Electronics",
  "Construction Materials",
  "Industrial Goods",
  "Others",
];

const SUGGESTED_VEHICLE_TYPES = [
  "CDD Box",
  "CDE",
  "Fuso",
  "Wingbox",
  "Tronton",
  "Pickup",
  "Reefer",
];

interface VehicleFormModalProps {
  mode: "create" | "edit";
  initialVehicle?: VehicleRecord | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function VehicleFormModal({
  mode,
  initialVehicle,
  onClose,
  onSuccess,
}: VehicleFormModalProps) {
  const [plateNumber, setPlateNumber] = useState(
    initialVehicle?.plate_number ?? ""
  );
  const [vehicleType, setVehicleType] = useState(
    initialVehicle?.vehicle_type ?? ""
  );
  const [maxWeightKg, setMaxWeightKg] = useState(
    initialVehicle ? String(initialVehicle.max_weight_kg) : ""
  );
  const [maxVolumeM3, setMaxVolumeM3] = useState(
    initialVehicle ? String(initialVehicle.max_volume_m3) : ""
  );
  const [selectedCargoTypes, setSelectedCargoTypes] = useState<string[]>(
    initialVehicle?.allowed_cargo_types ?? []
  );
  const [customCargoInput, setCustomCargoInput] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function toggleCargoType(category: string) {
    setSelectedCargoTypes((prev) => {
      const exists = prev.some(
        (item) => item.toLowerCase() === category.toLowerCase()
      );
      if (exists) {
        return prev.filter(
          (item) => item.toLowerCase() !== category.toLowerCase()
        );
      }
      return [...prev, category];
    });
  }

  function handleAddCustomCargo() {
    const trimmed = customCargoInput.trim();
    if (!trimmed) return;

    const exists = selectedCargoTypes.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase()
    );
    if (!exists) {
      setSelectedCargoTypes((prev) => [...prev, trimmed]);
    }
    setCustomCargoInput("");
  }

  function validateForm(): string | null {
    const normalizedPlate = plateNumber.trim();
    const normalizedType = vehicleType.trim();
    const weight = Number(maxWeightKg);
    const volume = Number(maxVolumeM3);

    if (normalizedPlate.length < 3 || normalizedPlate.length > 20) {
      return "Nomor polisi harus terdiri dari 3 hingga 20 karakter.";
    }

    if (normalizedType.length < 2 || normalizedType.length > 50) {
      return "Tipe kendaraan harus terdiri dari 2 hingga 50 karakter.";
    }

    if (!Number.isFinite(weight) || weight <= 0) {
      return "Kapasitas maksimum berat (kg) harus lebih besar dari 0.";
    }

    if (!Number.isFinite(volume) || volume <= 0) {
      return "Kapasitas maksimum volume (m³) harus lebih besar dari 0.";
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
      plate_number: plateNumber.trim().toUpperCase(),
      vehicle_type: vehicleType.trim(),
      max_weight_kg: Number(maxWeightKg),
      max_volume_m3: Number(maxVolumeM3),
      allowed_cargo_types: selectedCargoTypes,
    };

    const result =
      mode === "create"
        ? await createVehicle(payload)
        : await updateVehicle(initialVehicle!.id, payload);

    if (!result.ok) {
      setIsSubmitting(false);
      setErrorMessage(result.message);
      return;
    }

    setIsSubmitting(false);
    onSuccess();
  }

  const customTags = selectedCargoTypes.filter(
    (item) =>
      !PRESET_CARGO_TYPES.some(
        (preset) => preset.toLowerCase() === item.toLowerCase()
      )
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {mode === "create" ? "Tambah Kendaraan Baru" : "Edit Kendaraan"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {mode === "create"
                ? "Kendaraan baru otomatis berstatus aktif dan inspeksi 'unknown'."
                : "Perbarui spesifikasi kendaraan milik perusahaan Anda."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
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
                htmlFor="vehicle-plate"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Nomor Polisi <span className="text-rose-600">*</span>
              </label>
              <input
                id="vehicle-plate"
                type="text"
                required
                disabled={isSubmitting}
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="B 1234 XYZ"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm uppercase text-zinc-900 placeholder:normal-case placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="vehicle-type"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Tipe Kendaraan <span className="text-rose-600">*</span>
              </label>
              <input
                id="vehicle-type"
                type="text"
                required
                disabled={isSubmitting}
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                placeholder="CDD Box / Wingbox / Fuso"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_VEHICLE_TYPES.map((typeOption) => (
              <button
                key={typeOption}
                type="button"
                disabled={isSubmitting}
                onClick={() => setVehicleType(typeOption)}
                className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs transition ${
                  vehicleType.trim().toLowerCase() === typeOption.toLowerCase()
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                }`}
              >
                {typeOption}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="vehicle-weight"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Kapasitas Berat Maks. (kg) <span className="text-rose-600">*</span>
              </label>
              <input
                id="vehicle-weight"
                type="number"
                step="0.01"
                min="0.01"
                required
                disabled={isSubmitting}
                value={maxWeightKg}
                onChange={(e) => setMaxWeightKg(e.target.value)}
                placeholder="4000"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="vehicle-volume"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Kapasitas Volume Maks. (m³) <span className="text-rose-600">*</span>
              </label>
              <input
                id="vehicle-volume"
                type="number"
                step="0.001"
                min="0.001"
                required
                disabled={isSubmitting}
                value={maxVolumeM3}
                onChange={(e) => setMaxVolumeM3(e.target.value)}
                placeholder="16.5"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-zinc-800 dark:text-zinc-200">
              Jenis Barang yang Dapat Diangkut
            </span>

            <div className="flex flex-wrap gap-2">
              {PRESET_CARGO_TYPES.map((category) => {
                const isSelected = selectedCargoTypes.some(
                  (item) => item.toLowerCase() === category.toLowerCase()
                );

                return (
                  <button
                    key={category}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => toggleCargoType(category)}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition ${
                      isSelected
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    }`}
                  >
                    {isSelected ? `✓ ${category}` : category}
                  </button>
                );
              })}
            </div>

            {customTags.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {customTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-200"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => toggleCargoType(tag)}
                      className="cursor-pointer text-blue-600 hover:text-blue-900 dark:text-blue-300"
                      aria-label={`Hapus ${tag}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <input
                type="text"
                disabled={isSubmitting}
                value={customCargoInput}
                onChange={(e) => setCustomCargoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomCargo();
                  }
                }}
                placeholder="Tambah kategori barang lainnya..."
                className="flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              <button
                type="button"
                disabled={isSubmitting || !customCargoInput.trim()}
                onClick={handleAddCustomCargo}
                className="cursor-pointer rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                Tambah
              </button>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-zinc-100 pt-4 sm:flex-row sm:justify-end dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting && (
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              )}
              {isSubmitting
                ? "Menyimpan..."
                : mode === "create"
                  ? "Simpan Kendaraan"
                  : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
