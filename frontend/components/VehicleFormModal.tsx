"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  createVehicle,
  updateVehicle,
  type VehicleRecord,
} from "@/lib/api/vehicles";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleInputClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9A4B28]">
              Inventaris Armada
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#18324B]">
              {mode === "create" ? "Tambah Kendaraan Baru" : "Edit Kendaraan"}
            </h2>
            <p className="mt-1 text-xs text-[#18324B]/70">
              {mode === "create"
                ? "Kendaraan baru otomatis berstatus aktif dengan kondisi inspeksi belum diinspeksi."
                : "Perbarui spesifikasi kendaraan milik perusahaan Anda."}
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
                htmlFor="vehicle-plate"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Nomor Polisi <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="vehicle-plate"
                type="text"
                required
                disabled={isSubmitting}
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="B 1234 XYZ"
                className={`${consoleInputClass} mt-1.5 font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label
                htmlFor="vehicle-type"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Tipe Kendaraan <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="vehicle-type"
                type="text"
                required
                disabled={isSubmitting}
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                placeholder="CDD Box / Wingbox / Fuso"
                className={`${consoleInputClass} mt-1.5`}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_VEHICLE_TYPES.map((typeOption) => {
              const active =
                vehicleType.trim().toLowerCase() === typeOption.toLowerCase();
              return (
                <button
                  key={typeOption}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setVehicleType(typeOption)}
                  className={`cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                      : "border-[#18324B]/18 bg-[#ECE7DA]/70 text-[#18324B] hover:bg-[#ECE7DA]"
                  }`}
                >
                  {typeOption}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="vehicle-weight"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kapasitas Berat Maks. (kg){" "}
                <span className="text-[#8C3318]">*</span>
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
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="vehicle-volume"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kapasitas Volume Maks. (m³){" "}
                <span className="text-[#8C3318]">*</span>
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
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]">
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
                    className={`cursor-pointer rounded-[4px] border px-3 py-1 text-xs font-semibold transition-colors ${
                      isSelected
                        ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                        : "border-[#18324B]/18 bg-[#ECE7DA]/70 text-[#18324B] hover:bg-[#ECE7DA]"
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
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#C8754D]/45 bg-[#C8754D]/12 px-2.5 py-1 text-xs font-medium text-[#8C3F19]"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => toggleCargoType(tag)}
                      className="cursor-pointer font-bold text-[#8C3F19] hover:text-[#7C2D12]"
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
                aria-label="Tambah kategori barang kustom"
                className={consoleInputClass}
              />
              <button
                type="button"
                disabled={isSubmitting || !customCargoInput.trim()}
                onClick={handleAddCustomCargo}
                className={consoleSecondaryBtnClass}
              >
                Tambah
              </button>
            </div>
          </div>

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
                  ? "Simpan Kendaraan"
                  : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
