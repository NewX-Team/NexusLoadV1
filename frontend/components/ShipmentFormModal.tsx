"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  ALL_CARGO_CATEGORY_OPTIONS,
  STANDARD_CARGO_CATEGORIES,
  createCompanyShipment,
  updateCompanyShipment,
  type ShipmentRecord,
} from "@/lib/api/shipments";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleInputClass,
  consoleSecondaryBtnClass,
  consoleSelectClass,
} from "@/components/ConsolePrimitives";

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
      setErrorMessage(
        "Deadline pengiriman harus lebih lambat dari jadwal pickup."
      );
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9A4B28]">
              Permintaan Muatan
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#18324B]">
              {mode === "edit"
                ? "Edit Permintaan Pengiriman (Open)"
                : "Buat Permintaan Pengiriman Baru"}
            </h2>
            <p className="mt-1 text-xs text-[#18324B]/70">
              Permintaan akan disimpan dengan status{" "}
              <strong className="font-semibold">open</strong>. Satu permintaan
              pengiriman akan dipenuhi oleh satu booking penuh.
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {errorMessage && (
            <ConsoleAlert tone="error">{errorMessage}</ConsoleAlert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="shipment-origin"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Lokasi Asal <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="shipment-origin"
                type="text"
                required
                value={originLocation}
                onChange={(e) => setOriginLocation(e.target.value)}
                placeholder="Contoh: Kawasan Industri Cikarang"
                className={consoleInputClass}
              />
            </div>

            <div>
              <label
                htmlFor="shipment-destination"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Lokasi Tujuan <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="shipment-destination"
                type="text"
                required
                value={destinationLocation}
                onChange={(e) => setDestinationLocation(e.target.value)}
                placeholder="Contoh: Gudang Pelabuhan Tanjung Perak, Surabaya"
                className={consoleInputClass}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="shipment-pickup"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Jadwal Pickup <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="shipment-pickup"
                type="datetime-local"
                required
                value={pickupScheduledAt}
                onChange={(e) => setPickupScheduledAt(e.target.value)}
                className={`${consoleInputClass} font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="shipment-deadline"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Deadline Pengiriman <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="shipment-deadline"
                type="datetime-local"
                required
                value={deliveryDeadlineAt}
                onChange={(e) => setDeliveryDeadlineAt(e.target.value)}
                className={`${consoleInputClass} font-mono`}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="shipment-category"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kategori / Jenis Barang <span className="text-[#8C3318]">*</span>
              </label>
              <select
                id="shipment-category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className={`${consoleSelectClass} w-full`}
              >
                {ALL_CARGO_CATEGORY_OPTIONS.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="shipment-vehicle-type"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Jenis Kendaraan Diperlukan (Opsional)
              </label>
              <input
                id="shipment-vehicle-type"
                type="text"
                value={requiredVehicleType}
                onChange={(e) => setRequiredVehicleType(e.target.value)}
                placeholder="Contoh: Wingbox / Reefer / CDD Box"
                maxLength={50}
                className={consoleInputClass}
              />
            </div>
          </div>

          {selectedCategory === "Others" && (
            <div>
              <label
                htmlFor="shipment-custom-cargo"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Kategori Barang Manual (Opsional — kosongkan untuk simpan sebagai{" "}
                <span className="font-mono">Others</span>)
              </label>
              <input
                id="shipment-custom-cargo"
                type="text"
                value={customCargoType}
                onChange={(e) => setCustomCargoType(e.target.value)}
                placeholder="Masukkan jenis barang spesifik (mis. Farmasi, Tekstil)..."
                maxLength={100}
                className={consoleInputClass}
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="shipment-weight"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Berat Muatan (kg) <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="shipment-weight"
                type="number"
                required
                step="0.01"
                min="0.01"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="Contoh: 2500"
                className={`${consoleInputClass} font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="shipment-volume"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Volume Muatan (m³) <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="shipment-volume"
                type="number"
                required
                step="0.001"
                min="0.001"
                value={volumeM3}
                onChange={(e) => setVolumeM3(e.target.value)}
                placeholder="Contoh: 12.5"
                className={`${consoleInputClass} font-mono`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="shipment-notes"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
            >
              Catatan Tambahan (Opsional)
            </label>
            <textarea
              id="shipment-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Butuh forklift saat bongkar, suhu penyimpanan 2-8°C..."
              className={`${consoleInputClass} min-h-20`}
            />
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-[#18324B]/14 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className={consoleSecondaryBtnClass}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={consoleAccentBtnClass}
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
