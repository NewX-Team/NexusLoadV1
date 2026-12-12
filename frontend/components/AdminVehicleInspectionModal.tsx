"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  fetchAdminVehicleInspections,
  recordAdminVehicleInspection,
  type AdminCompanyVehicle,
} from "@/lib/api/admin";
import type {
  OfficialVehicleInspectionResult,
  VehicleInspectionRecord,
  VehicleRecord,
} from "@/lib/api/vehicles";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";

interface AdminVehicleInspectionModalProps {
  initialVehicle: AdminCompanyVehicle;
  companyName: string;
  onClose: () => void;
  onInspectionRecorded: () => Promise<void> | void;
}

function getTodayDateInputValue(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatInspectionDate(value?: string | null): string {
  if (!value) return "-";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("id-ID", { dateStyle: "medium" });
}

export function AdminVehicleInspectionModal({
  initialVehicle,
  companyName,
  onClose,
  onInspectionRecorded,
}: AdminVehicleInspectionModalProps) {
  const [vehicle, setVehicle] = useState<VehicleRecord>(initialVehicle);
  const [inspections, setInspections] = useState<VehicleInspectionRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [inspectionDate, setInspectionDate] = useState<string>(() =>
    getTodayDateInputValue()
  );
  const [conditionStatus, setConditionStatus] =
    useState<OfficialVehicleInspectionResult>("fit");
  const [findings, setFindings] = useState("");
  const [recommendedAction, setRecommendedAction] = useState("");
  const [nextInspectionDate, setNextInspectionDate] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoadingHistory(true);
      setHistoryError(null);
      const res = await fetchAdminVehicleInspections(initialVehicle.id, signal);
      if (signal?.aborted) return;

      setIsLoadingHistory(false);
      if (!res.ok) {
        setHistoryError(res.message);
        return;
      }

      setVehicle(res.data.vehicle);
      setInspections(res.data.inspections);
    },
    [initialVehicle.id]
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitialHistory() {
      const res = await fetchAdminVehicleInspections(
        initialVehicle.id,
        controller.signal
      );
      if (controller.signal.aborted) return;

      setIsLoadingHistory(false);
      if (!res.ok) {
        setHistoryError(res.message);
        return;
      }

      setVehicle(res.data.vehicle);
      setInspections(res.data.inspections);
    }

    void loadInitialHistory();
    return () => controller.abort();
  }, [initialVehicle.id]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    setSubmitSuccess(null);

    if (!inspectionDate.trim()) {
      setSubmitError("Tanggal inspeksi wajib diisi.");
      return;
    }

    if (
      nextInspectionDate.trim() &&
      nextInspectionDate.trim() < inspectionDate.trim()
    ) {
      setSubmitError(
        "Tanggal inspeksi berikutnya tidak boleh lebih awal dari tanggal inspeksi."
      );
      return;
    }

    setIsSubmitting(true);
    const res = await recordAdminVehicleInspection(initialVehicle.id, {
      inspection_date: inspectionDate.trim(),
      condition_status: conditionStatus,
      findings: findings.trim() || undefined,
      recommended_action: recommendedAction.trim() || undefined,
      next_inspection_date: nextInspectionDate.trim() || undefined,
    });

    if (!res.ok) {
      setIsSubmitting(false);
      setSubmitError(res.message);
      return;
    }

    setIsSubmitting(false);
    setVehicle(res.data.vehicle);
    setFindings("");
    setRecommendedAction("");
    setNextInspectionDate("");

    const noteSuffix = res.data.operational_status_note
      ? ` (${res.data.operational_status_note})`
      : "";
    setSubmitSuccess(
      `Hasil inspeksi '${res.data.inspection.condition_status}' berhasil dicatat dan status kendaraan diperbarui.${noteSuffix}`
    );

    await Promise.all([loadHistory(), Promise.resolve(onInspectionRecorded())]);
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-vehicle-inspection-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">
              Inspeksi Kendaraan Resmi (Super Admin)
            </p>
            <h3
              id="admin-vehicle-inspection-title"
              className="mt-1 font-mono text-xl font-bold text-zinc-950 dark:text-zinc-50"
            >
              {vehicle.plate_number}
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {vehicle.vehicle_type} · {companyName} ·{" "}
              {Number.isFinite(vehicle.max_weight_kg)
                ? vehicle.max_weight_kg.toLocaleString("id-ID")
                : "-"}{" "}
              kg /{" "}
              {Number.isFinite(vehicle.max_volume_m3)
                ? vehicle.max_volume_m3.toLocaleString("id-ID")
                : "-"}{" "}
              m³
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <OperationalStatusBadge status={vehicle.status} />
              <InspectionStatusBadge status={vehicle.inspection_status} />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
            aria-label="Tutup modal inspeksi kendaraan"
          >
            ✕
          </button>
        </div>

        <div className="mt-5 space-y-6">
          {/* Form Catat Inspeksi */}
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50"
          >
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Catat Hasil Inspeksi Baru
            </h4>

            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {submitError}
              </div>
            )}

            {submitSuccess && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                {submitSuccess}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="inspection-date"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Tanggal Inspeksi *
                </label>
                <input
                  id="inspection-date"
                  type="date"
                  required
                  disabled={isSubmitting}
                  value={inspectionDate}
                  onChange={(e) => setInspectionDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="inspection-condition"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Hasil Inspeksi *
                </label>
                <select
                  id="inspection-condition"
                  disabled={isSubmitting}
                  value={conditionStatus}
                  onChange={(e) =>
                    setConditionStatus(
                      e.target.value as OfficialVehicleInspectionResult
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="fit">Layak Jalan (fit)</option>
                  <option value="needs_attention">
                    Perlu Perhatian (needs_attention)
                  </option>
                  <option value="not_roadworthy">
                    Tidak Layak Jalan (not_roadworthy)
                  </option>
                </select>
              </div>
            </div>

            {conditionStatus === "not_roadworthy" && (
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                Kendaraan yang ditandai <strong>not_roadworthy</strong> otomatis
                diblokir dari publikasi perjalanan baru, pemindaian backhaul AI,
                serta aktivasi ulang status operasional.
              </div>
            )}

            <div>
              <label
                htmlFor="inspection-findings"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Temuan Inspeksi (Opsional)
              </label>
              <textarea
                id="inspection-findings"
                rows={2}
                disabled={isSubmitting}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                placeholder="Contoh: Kondisi rem, ban, lampu, dan dokumen KIR..."
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="inspection-action"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Tindakan yang Disarankan (Opsional)
                </label>
                <input
                  id="inspection-action"
                  type="text"
                  disabled={isSubmitting}
                  value={recommendedAction}
                  onChange={(e) => setRecommendedAction(e.target.value)}
                  placeholder="Contoh: Servis rem sebelum trip jauh"
                  className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="next-inspection-date"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Jadwal Inspeksi Berikutnya (Opsional)
                </label>
                <input
                  id="next-inspection-date"
                  type="date"
                  disabled={isSubmitting}
                  value={nextInspectionDate}
                  onChange={(e) => setNextInspectionDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-purple-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="cursor-pointer rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? "Menyimpan..." : "Simpan Hasil Inspeksi"}
              </button>
            </div>
          </form>

          {/* Riwayat Inspeksi */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Riwayat Inspeksi ({inspections.length})
            </h4>

            {isLoadingHistory ? (
              <div className="space-y-2">
                <div className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
                <div className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
              </div>
            ) : historyError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {historyError}
              </div>
            ) : inspections.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                Belum ada catatan inspeksi resmi untuk kendaraan ini. Status
                default saat ini adalah <code className="font-mono">unknown</code>.
              </p>
            ) : (
              <div className="space-y-2.5">
                {inspections.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-zinc-200 bg-white p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatInspectionDate(item.inspection_date)}
                        </span>
                        <InspectionStatusBadge status={item.condition_status} />
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        Inspektur: {item.inspected_by_username || "-"}
                      </span>
                    </div>

                    {item.findings && (
                      <p className="mt-2 text-zinc-700 dark:text-zinc-300">
                        <strong>Temuan:</strong> {item.findings}
                      </p>
                    )}

                    {item.recommended_action && (
                      <p className="mt-1 text-zinc-700 dark:text-zinc-300">
                        <strong>Tindakan:</strong> {item.recommended_action}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span>
                        Inspeksi Berikutnya:{" "}
                        {formatInspectionDate(item.next_inspection_date)}
                      </span>
                      <span>
                        Dicatat:{" "}
                        {new Date(item.created_at).toLocaleString("id-ID")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
