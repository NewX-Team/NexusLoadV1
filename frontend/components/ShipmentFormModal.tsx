"use client";

import { useState, type FormEvent } from "react";
import {
  ALL_CARGO_CATEGORY_OPTIONS,
  STANDARD_CARGO_CATEGORIES,
  createCompanyShipment,
  updateCompanyShipment,
  type ShipmentRecord,
} from "@/lib/api/shipments";

interface ShipmentFormModalProps {
  mode: "create" | "edit";
  initialShipment?: ShipmentRecord | null;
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

function resolveInitialCargoState(cargoType?: string | null): {
  selectedCategory: string;
  customCargo: string;
} {
  if (!cargoType) {
    return {
      selectedCategory: ALL_CARGO_CATEGORY_OPTIONS[0],
      customCargo: "",
    };
  }

  const isStandard = (STANDARD_CARGO_CATEGORIES as readonly string[]).includes(
    cargoType
  );
  if (isStandard || cargoType === "Others") {
    return { selectedCategory: cargoType, customCargo: "" };
  }

  return { selectedCategory: "Others", customCargo: cargoType };
}

export function ShipmentFormModal({
  mode,
  initialShipment,
  onClose,
  onSuccess,
}: ShipmentFormModalProps) {
  const initialCargo = resolveInitialCargoState(initialShipment?.cargo_type);

  const [originLocation, setOriginLocation] = useState(
    initialShipment?.origin_location ?? ""
  );
  const [destinationLocation, setDestinationLocation] = useState(
    initialShipment?.destination_location ?? ""
  );
  const [pickupScheduledAt, setPickupScheduledAt] = useState(
    toDatetimeLocalValue(initialShipment?.pickup_scheduled_at)
  );
  const [deliveryDeadlineAt, setDeliveryDeadlineAt] = useState(
    toDatetimeLocalValue(initialShipment?.delivery_deadline_at)
  );
  const [selectedCategory, setSelectedCategory] = useState(
    initialCargo.selectedCategory
  );
  const [customCargoType, setCustomCargoType] = useState(
    initialCargo.customCargo
  );
  const [weightKg, setWeightKg] = useState(
    initialShipment ? String(initialShipment.weight_kg) : ""
  );
  const [volumeM3, setVolumeM3] = useState(
    initialShipment ? String(initialShipment.volume_m3) : ""
  );
  const [requiredVehicleType, setRequiredVehicleType] = useState(
    initialShipment?.required_vehicle_type ?? ""
  );
  const [notes, setNotes] = useState(initialShipment?.notes ?? "");

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");

    if (!originLocation.trim() || !destinationLocation.trim()) {
      setErrorMessage("Lokasi asal dan tujuan pengiriman wajib diisi.");
      return;
    }

    if (!pickupScheduledAt || !deliveryDeadlineAt) {
      setErrorMessage("Jadwal pickup dan deadline pengiriman wajib diisi.");
      return;
    }

    const pickupDate = new Date(pickupScheduledAt);
    const deadlineDate = new Date(deliveryDeadlineAt);
    if (
      Number.isNaN(pickupDate.getTime()) ||
      Number.isNaN(deadlineDate.getTime()) ||
      deadlineDate.getTime() <= pickupDate.getTime()
    ) {
      setErrorMessage("Deadline pengiriman harus lebih lambat dari jadwal pickup.");
      return;
    }

    const finalCargoType =
      selectedCategory === "Others" && customCargoType.trim()
        ? customCargoType.trim()
        : selectedCategory === "Others"
        ? "Others"
        : selectedCategory;

    if (!finalCargoType.trim()) {
      setErrorMessage("Jenis barang wajib diisi.");
      return;
    }

    const parsedWeight = Number(weightKg);
    const parsedVolume = Number(volumeM3);
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) {
      setErrorMessage("Berat barang (kg) harus lebih besar dari 0.");
      return;
    }
    if (!Number.isFinite(parsedVolume) || parsedVolume <= 0) {
      setErrorMessage("Volume barang (m³) harus lebih besar dari 0.");
      return;
    }

    const payload = {
      origin_location: originLocation.trim(),
      destination_location: destinationLocation.trim(),
      pickup_scheduled_at: pickupDate.toISOString(),
      delivery_deadline_at: deadlineDate.toISOString(),
      cargo_type: finalCargoType,
      weight_kg: parsedWeight,
      volume_m3: parsedVolume,
      required_vehicle_type: requiredVehicleType.trim() || null,
      notes: notes.trim() || null,
    };

    setSubmitting(true);
    const res =
      mode === "edit" && initialShipment
        ? await updateCompanyShipment(initialShipment.id, payload)
        : await createCompanyShipment(payload);
    setSubmitting(false);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    onSuccess();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {mode === "edit"
                ? "Edit Permintaan Pengiriman (Open)"
                : "Buat Permintaan Pengiriman Baru"}
            </h2>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              Permintaan akan disimpan dengan status <strong>open</strong>.
              Satu permintaan pengiriman akan dipenuhi oleh satu booking penuh.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {errorMessage && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Lokasi Asal <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={originLocation}
                onChange={(e) => setOriginLocation(e.target.value)}
                placeholder="Contoh: Kawasan Industri Cikarang"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Lokasi Tujuan <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={destinationLocation}
                onChange={(e) => setDestinationLocation(e.target.value)}
                placeholder="Contoh: Gudang Pelabuhan Tanjung Perak, Surabaya"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Jadwal Pickup <span className="text-red-500">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={pickupScheduledAt}
                onChange={(e) => setPickupScheduledAt(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Deadline Pengiriman <span className="text-red-500">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={deliveryDeadlineAt}
                onChange={(e) => setDeliveryDeadlineAt(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Kategori / Jenis Barang <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                {ALL_CARGO_CATEGORY_OPTIONS.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Jenis Kendaraan Diperlukan (Opsional)
              </label>
              <input
                type="text"
                value={requiredVehicleType}
                onChange={(e) => setRequiredVehicleType(e.target.value)}
                placeholder="Contoh: Wingbox / Reefer / CDD Box"
                maxLength={50}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          {selectedCategory === "Others" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Kategori Barang Manual (Opsional — kosongkan untuk simpan sebagai{" "}
                <span className="font-semibold">Others</span>)
              </label>
              <input
                type="text"
                value={customCargoType}
                onChange={(e) => setCustomCargoType(e.target.value)}
                placeholder="Masukkan jenis barang spesifik (mis. Farmasi, Tekstil)..."
                maxLength={100}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Berat Muatan (kg) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                required
                step="0.01"
                min="0.01"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="Contoh: 2500"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Volume Muatan (m³) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                required
                step="0.001"
                min="0.001"
                value={volumeM3}
                onChange={(e) => setVolumeM3(e.target.value)}
                placeholder="Contoh: 12.5"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Catatan Tambahan (Opsional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Butuh forklift saat bongkar, suhu penyimpanan 2-8°C..."
              className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting
                ? "Menyimpan..."
                : mode === "edit"
                ? "Simpan Perubahan"
                : "Buat Permintaan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
