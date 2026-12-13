"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ClipboardCheck, ShieldAlert, X } from "lucide-react";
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
  OFFICIAL_INSPECTION_OPTIONS,
  formatAdminDate,
  formatAdminDateTime,
  formatInspectionStatusAdmin,
} from "@/lib/admin/humanize";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consoleInputClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const MODAL_OFFICIAL_INSPECTION_OPTIONS: AppSelectOption[] =
  OFFICIAL_INSPECTION_OPTIONS.map((opt) => ({
    value: opt.value,
    label: opt.label,
    description: opt.impactDescription,
  }));

interface AdminVehicleInspectionModalProps {
  companyName: string;
  vehicle: AdminCompanyVehicle;
  onClose: () => void;
  onInspectionRecorded: (updatedVehicle: VehicleRecord) => void;
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function AdminVehicleInspectionModal({
  companyName,
  vehicle,
  onClose,
  onInspectionRecorded,
}: AdminVehicleInspectionModalProps) {
  const [currentVehicle, setCurrentVehicle] = useState<VehicleRecord>(vehicle);
  const [inspections, setInspections] = useState<VehicleInspectionRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [inspectionDate, setInspectionDate] = useState<string>(
    getTodayDateString
  );
  const [conditionStatus, setConditionStatus] =
    useState<OfficialVehicleInspectionResult>("fit");
  const [findings, setFindings] = useState("");
  const [recommendedAction, setRecommendedAction] = useState("");
  const [nextInspectionDate, setNextInspectionDate] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmUnroadworthy, setConfirmUnroadworthy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      setHistoryError(null);
      const res = await fetchAdminVehicleInspections(vehicle.id, signal);
      if (signal?.aborted) return;

      if (!res.ok) {
        setHistoryError(res.message);
        setIsLoadingHistory(false);
        return;
      }

      setCurrentVehicle(res.data.vehicle);
      setInspections(res.data.inspections);
      setIsLoadingHistory(false);
    },
    [vehicle.id]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminVehicleInspections(vehicle.id, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setHistoryError(res.message);
        setIsLoadingHistory(false);
        return;
      }
      setCurrentVehicle(res.data.vehicle);
      setInspections(res.data.inspections);
      setIsLoadingHistory(false);
    });
    return () => controller.abort();
  }, [vehicle.id]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isSubmitting]);

  function validateForm(): string | null {
    if (!inspectionDate.trim()) {
      return "Tanggal inspeksi wajib diisi.";
    }
    if (nextInspectionDate.trim() && nextInspectionDate < inspectionDate) {
      return "Tanggal inspeksi berikutnya tidak boleh lebih awal dari tanggal inspeksi saat ini.";
    }
    return null;
  }

  async function submitInspectionRecord() {
    setSubmitError(null);
    setSubmitSuccess(null);

    const validationError = validateForm();
    if (validationError) {
      setSubmitError(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await recordAdminVehicleInspection(vehicle.id, {
        inspection_date: inspectionDate,
        condition_status: conditionStatus,
        findings: findings.trim() || undefined,
        recommended_action: recommendedAction.trim() || undefined,
        next_inspection_date: nextInspectionDate.trim() || undefined,
      });

      if (!res.ok) {
        setSubmitError(res.message);
        return;
      }

      setCurrentVehicle(res.data.vehicle);
      setInspections((prev) => [res.data.inspection, ...prev]);
      setSubmitSuccess(
        `Inspeksi resmi kendaraan ${res.data.vehicle.plate_number} berhasil dicatat dan kondisi inspeksi diperbarui.`
      );
      setFindings("");
      setRecommendedAction("");
      setNextInspectionDate("");
      setConfirmUnroadworthy(false);
      onInspectionRecorded(res.data.vehicle);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    const validationError = validateForm();
    if (validationError) {
      setSubmitError(validationError);
      return;
    }

    if (conditionStatus === "not_roadworthy" && !confirmUnroadworthy) {
      setConfirmUnroadworthy(true);
      return;
    }

    void submitInspectionRecord();
  }

  const selectedOptionMeta =
    OFFICIAL_INSPECTION_OPTIONS.find((opt) => opt.value === conditionStatus) ??
    OFFICIAL_INSPECTION_OPTIONS[0];
  const currentInspectionMeta = formatInspectionStatusAdmin(
    currentVehicle.inspection_status
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/72 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-vehicle-inspection-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] text-[#18324B] shadow-lg">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/15 bg-[#18324B] px-5 py-4 text-[#F4F1E8]">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8754D]">
              Inspeksi Resmi Kendaraan · Append-Only
            </p>
            <h2
              id="admin-vehicle-inspection-modal-title"
              className="mt-1 font-mono text-lg font-bold tracking-tight"
            >
              {currentVehicle.plate_number} · {currentVehicle.vehicle_type}
            </h2>
            <p className="mt-0.5 text-xs text-[#F4F1E8]/75">
              Perusahaan: {companyName} · Kapasitas{" "}
              {currentVehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
              {currentVehicle.max_volume_m3} m³
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup jendela inspeksi"
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-[#F4F1E8]/20 text-[#F4F1E8]/85 transition-colors hover:bg-[#F4F1E8]/12 hover:text-[#F4F1E8] disabled:opacity-50 sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Separated Operational Status vs Inspection Condition */}
          <div className="grid grid-cols-1 gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#F4F1E8] p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/64">
                Status Operasional Perusahaan
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <OperationalStatusBadge status={currentVehicle.status} />
                <span className="text-xs text-[#18324B]/70">
                  Dikelola oleh perusahaan
                </span>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/64">
                Kondisi Inspeksi Resmi (Saat Ini)
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <InspectionStatusBadge
                  status={currentVehicle.inspection_status}
                />
                <span className="text-xs text-[#18324B]/70">
                  Otoritas Super Admin
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#18324B]/74">
                {currentInspectionMeta.impactSummary}
              </p>
            </div>
          </div>

          {/* Form to record new official inspection */}
          <form
            onSubmit={handleFormSubmit}
            className="space-y-4 rounded-[6px] border border-[#18324B]/18 bg-[#F4F1E8]/60 p-4"
          >
            <div className="flex items-center gap-2">
              <ClipboardCheck
                className="h-4 w-4 text-[#C8754D]"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <h3 className="text-sm font-bold text-[#18324B]">
                Catat Hasil Inspeksi Baru
              </h3>
            </div>

            {submitError && <ConsoleAlert tone="error">{submitError}</ConsoleAlert>}
            {submitSuccess && (
              <ConsoleAlert tone="success">{submitSuccess}</ConsoleAlert>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="modal-inspection-date"
                  className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                >
                  Tanggal Inspeksi <span className="text-[#8C3318]">*</span>
                </label>
                <input
                  id="modal-inspection-date"
                  type="date"
                  required
                  value={inspectionDate}
                  onChange={(e) => {
                    setInspectionDate(e.target.value);
                    setConfirmUnroadworthy(false);
                  }}
                  className={consoleInputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="modal-condition-status"
                  className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                >
                  Hasil Kondisi Inspeksi{" "}
                  <span className="text-[#8C3318]">*</span>
                </label>
                <AppSelect
                  id="modal-condition-status"
                  value={conditionStatus}
                  onChange={(val) => {
                    setConditionStatus(val as OfficialVehicleInspectionResult);
                    setConfirmUnroadworthy(false);
                  }}
                  options={MODAL_OFFICIAL_INSPECTION_OPTIONS}
                  minMenuWidth={280}
                />
              </div>
            </div>

            <div className="rounded-[4px] border border-[#18324B]/15 bg-[#FBF9F4] px-3.5 py-2.5 text-xs text-[#18324B]/78">
              <span className="font-semibold text-[#18324B]">
                Dampak status &ldquo;{selectedOptionMeta.label}&rdquo;:{" "}
              </span>
              {selectedOptionMeta.impactDescription}
            </div>

            <div>
              <label
                htmlFor="modal-next-inspection-date"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Jadwal Inspeksi Berikutnya (Opsional)
              </label>
              <input
                id="modal-next-inspection-date"
                type="date"
                value={nextInspectionDate}
                min={inspectionDate || undefined}
                onChange={(e) => setNextInspectionDate(e.target.value)}
                className={consoleInputClass}
              />
            </div>

            <div>
              <label
                htmlFor="modal-inspection-findings"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Catatan Temuan Teknis (Opsional)
              </label>
              <textarea
                id="modal-inspection-findings"
                rows={2}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                placeholder="Contoh: Sistem pengereman, ban belakang, atau kelistrikan lampu diperiksa..."
                className={consoleInputClass}
              />
            </div>

            <div>
              <label
                htmlFor="modal-inspection-action"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Rekomendasi Tindakan Perbaikan (Opsional)
              </label>
              <textarea
                id="modal-inspection-action"
                rows={2}
                value={recommendedAction}
                onChange={(e) => setRecommendedAction(e.target.value)}
                placeholder="Contoh: Ganti kampas rem sebelum jadwal operasional jarak jauh berikutnya."
                className={consoleInputClass}
              />
            </div>

            {confirmUnroadworthy && (
              <div
                role="alert"
                className="rounded-[6px] border border-[#8C3318]/45 bg-[#8C3318]/10 p-3.5 text-xs text-[#7C2D12]"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#8C3318]"
                    strokeWidth={1.8}
                  />
                  <div className="space-y-2">
                    <p className="font-bold">
                      Konfirmasi Penetapan Tidak Layak Jalan
                    </p>
                    <p className="leading-relaxed">
                      Kendaraan{" "}
                      <span className="font-mono font-semibold">
                        {currentVehicle.plate_number}
                      </span>{" "}
                      akan langsung ditandai Tidak Layak Jalan dan dikecualikan
                      dari pencocokan muatan balik. Catatan ini bersifat permanen.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              {confirmUnroadworthy ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmUnroadworthy(false)}
                    disabled={isSubmitting}
                    className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
                  >
                    Batal Konfirmasi
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className={`${consoleDangerBtnClass} min-h-11 sm:min-h-10`}
                  >
                    {isSubmitting
                      ? "Menyimpan..."
                      : "Ya, Simpan Tidak Layak Jalan"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className={`${
                      conditionStatus === "not_roadworthy"
                        ? consoleAccentBtnClass
                        : consolePrimaryBtnClass
                    } min-h-11 sm:min-h-10`}
                  >
                    {isSubmitting
                      ? "Menyimpan..."
                      : conditionStatus === "not_roadworthy"
                      ? "Lanjutkan Konfirmasi Tidak Layak"
                      : "Simpan Hasil Inspeksi"}
                  </button>
                </>
              )}
            </div>
          </form>

          {/* Chronological append-only inspection history */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#18324B]">
                Riwayat Inspeksi Kronologis ({inspections.length})
              </h3>
              <span className="text-[11px] text-[#18324B]/62">
                Pencatatan berurutan terbaru di atas (tidak dapat disunting)
              </span>
            </div>

            {isLoadingHistory ? (
              <div className="flex items-center gap-2.5 rounded-[6px] border border-[#18324B]/14 bg-[#F4F1E8] px-4 py-5 text-xs text-[#18324B]/72">
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
                <span>Memuat riwayat inspeksi...</span>
              </div>
            ) : historyError ? (
              <ConsoleAlert tone="error">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{historyError}</span>
                  <button
                    type="button"
                    onClick={() => void loadHistory()}
                    className={consoleSecondaryBtnClass}
                  >
                    Muat Ulang
                  </button>
                </div>
              </ConsoleAlert>
            ) : inspections.length === 0 ? (
              <div className="rounded-[6px] border border-dashed border-[#18324B]/24 bg-[#F4F1E8]/50 px-4 py-6 text-center text-xs text-[#18324B]/70">
                Belum ada riwayat inspeksi resmi tercatat untuk kendaraan ini.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {inspections.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-[6px] border border-[#18324B]/15 bg-[#FBF9F4] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <InspectionStatusBadge status={item.condition_status} />
                        <span className="font-mono font-semibold text-[#18324B]">
                          {formatAdminDate(item.inspection_date)}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#18324B]/64">
                        Inspektur:{" "}
                        <span className="font-medium text-[#18324B]">
                          {item.inspected_by_username || "Super Admin"}
                        </span>{" "}
                        · {formatAdminDateTime(item.created_at)}
                      </span>
                    </div>

                    {item.findings && (
                      <p className="mt-2 leading-relaxed text-[#18324B]/82">
                        <span className="font-semibold text-[#18324B]">
                          Temuan:{" "}
                        </span>
                        {item.findings}
                      </p>
                    )}

                    {item.recommended_action && (
                      <p className="mt-1 leading-relaxed text-[#18324B]/82">
                        <span className="font-semibold text-[#18324B]">
                          Rekomendasi:{" "}
                        </span>
                        {item.recommended_action}
                      </p>
                    )}

                    {item.next_inspection_date && (
                      <p className="mt-1.5 text-[11px] font-medium text-[#9A4B28]">
                        Jadwal inspeksi berikutnya:{" "}
                        <span className="font-mono">
                          {formatAdminDate(item.next_inspection_date)}
                        </span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
