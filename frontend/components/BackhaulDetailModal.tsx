"use client";

import {
  formatBackhaulDateTime,
  formatHoursValue,
  formatNormalizedScore,
  getDeadlineSlackHours,
  getReturnDurationHours,
  getTurnaroundHours,
  hasEvaluatedRiskFlags,
  type AllowedBackhaulStatusTransition,
  type BackhaulRecommendationItem,
} from "@/lib/api/backhaul";
import { BackhaulStatusBadge } from "@/components/BackhaulStatusBadge";
import { getOperationalRiskSeverityMeta } from "@/components/OperationalRiskBadge";
import { TripStatusBadge } from "@/components/TripStatusBadge";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";

interface BackhaulDetailModalProps {
  recommendation: BackhaulRecommendationItem;
  isUpdatingStatus: boolean;
  actionFeedback: { type: "success" | "error"; message: string } | null;
  onClose: () => void;
  onUpdateStatus: (
    recommendationId: string,
    nextStatus: AllowedBackhaulStatusTransition
  ) => void;
}

function formatRecordValue(value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(4);
  }
  if (typeof value === "string") {
    return value.length > 0 ? value : "-";
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "-";
    return value.map((item) => formatRecordValue(item)).join(", ");
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "-";
    return entries.map(([k, v]) => `${k}: ${formatRecordValue(v)}`).join(", ");
  }
  return String(value);
}

function RiskKeyValuePanel({
  heading,
  entries,
}: {
  heading: string;
  entries: Array<[string, unknown]>;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-zinc-200/80 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
        {heading}
      </p>
      <dl className="mt-1.5 space-y-1.5 text-[11px]">
        {entries.length > 0 ? (
          entries.map(([k, v]) => (
            <div
              key={k}
              className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-2"
            >
              <dt className="min-w-0 shrink-0 break-words font-mono text-zinc-500 dark:text-zinc-400">
                {k}
              </dt>
              <dd className="min-w-0 break-words [overflow-wrap:anywhere] font-mono font-semibold text-zinc-900 sm:text-right dark:text-zinc-100">
                {formatRecordValue(v)}
              </dd>
            </div>
          ))
        ) : (
          <p className="text-zinc-400">-</p>
        )}
      </dl>
    </div>
  );
}

export function BackhaulDetailModal({
  recommendation: rec,
  isUpdatingStatus,
  actionFeedback,
  onClose,
  onUpdateStatus,
}: BackhaulDetailModalProps) {
  const turnaroundHours = getTurnaroundHours(rec);
  const returnDurationHours = getReturnDurationHours(rec);
  const deadlineSlackHours = getDeadlineSlackHours(rec);
  const evaluatedRiskFlags = hasEvaluatedRiskFlags(rec);
  const isLocked = rec.status === "dismissed" || rec.status === "expired";

  const weightUtilRatio =
    rec.explanation?.weight_utilization_ratio ??
    rec.features?.weight_utilization_ratio;
  const volumeUtilRatio =
    rec.explanation?.volume_utilization_ratio ??
    rec.features?.volume_utilization_ratio;
  const proxyNote =
    rec.estimated_return_schedule.return_duration_proxy_note ||
    rec.explanation?.return_duration_proxy_note ||
    "Estimasi jadwal kembali menggunakan proksi durasi rencana Trip 1 dan asumsi buffer pickup, bukan prediksi kondisi lalu lintas aktual.";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backhaul-detail-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BackhaulStatusBadge status={rec.status} />
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                Peringkat #{rec.rank} (v{rec.model_version})
              </span>
            </div>
            <h2
              id="backhaul-detail-title"
              className="mt-2 break-words text-xl font-bold text-zinc-950 dark:text-zinc-50"
            >
              {rec.estimated_return_origin} → {rec.estimated_return_destination}
            </h2>
            <p className="mt-1 break-words text-xs text-zinc-500 dark:text-zinc-400">
              Trip 1: {rec.first_trip_origin} → {rec.first_trip_destination} ·
              Pengirim: {rec.requester_company_name}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 sm:min-h-0 sm:min-w-0 dark:hover:bg-zinc-800"
            aria-label="Tutup modal detail rekomendasi"
          >
            ✕
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {actionFeedback && (
            <div
              role="alert"
              className={`rounded-xl border px-4 py-3 text-sm ${
                actionFeedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
              }`}
            >
              {actionFeedback.message}
            </div>
          )}

          {/* Route + Vehicle + Cargo */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Informasi Rute & Armada
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Trip Awal (Trip 1)
                  </dt>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
                    <span>
                      {rec.first_trip_origin} → {rec.first_trip_destination}
                    </span>
                    <TripStatusBadge status={rec.first_trip_schedule.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Estimasi Rute Balik
                  </dt>
                  <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                    {rec.estimated_return_origin} →{" "}
                    {rec.estimated_return_destination}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Kendaraan & Status Inspeksi
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2 text-zinc-900 dark:text-zinc-100">
                    <span className="font-mono font-semibold">
                      {rec.vehicle.plate_number}
                    </span>
                    <span>({rec.vehicle.vehicle_type})</span>
                    <InspectionStatusBadge status={rec.vehicle.inspection_status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Kapasitas Kendaraan
                  </dt>
                  <dd className="mt-0.5 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                    {rec.vehicle.max_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                    {rec.vehicle.max_volume_m3.toLocaleString("id-ID")} m³
                  </dd>
                </div>
              </dl>
            </section>

            <section className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Informasi Muatan & Pengirim
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Perusahaan Pengirim
                  </dt>
                  <dd className="mt-0.5 break-words font-semibold text-zinc-900 dark:text-zinc-100">
                    {rec.requester_company_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Jenis Muatan & Kebutuhan Kendaraan
                  </dt>
                  <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                    {rec.shipment.cargo_type} · Pref:{" "}
                    {rec.shipment.required_vehicle_type || "Tidak disyaratkan"}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    Berat & Volume Muatan
                  </dt>
                  <dd className="mt-0.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                    {rec.shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                    {rec.shipment.volume_m3.toLocaleString("id-ID")} m³
                  </dd>
                </div>
                {(typeof weightUtilRatio === "number" ||
                  typeof volumeUtilRatio === "number") && (
                  <div>
                    <dt className="text-zinc-500 dark:text-zinc-400">
                      Rasio Utilisasi Kapasitas
                    </dt>
                    <dd className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                      Berat:{" "}
                      {typeof weightUtilRatio === "number"
                        ? weightUtilRatio.toFixed(4)
                        : "-"}{" "}
                      · Volume:{" "}
                      {typeof volumeUtilRatio === "number"
                        ? volumeUtilRatio.toFixed(4)
                        : "-"}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          </div>

          {/* Schedule */}
          <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/30">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Jadwal & Estimasi Turnaround
            </h3>
            <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Jadwal Pickup Muatan
                </dt>
                <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                  {formatBackhaulDateTime(rec.shipment.pickup_scheduled_at)}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Batas Pengiriman (Deadline)
                </dt>
                <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                  {formatBackhaulDateTime(rec.shipment.delivery_deadline_at)}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Asumsi Buffer Pickup
                </dt>
                <dd className="mt-0.5 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {formatHoursValue(
                    rec.estimated_return_schedule.pickup_buffer_assumption_hours
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Est. Keberangkatan Balik
                </dt>
                <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                  {formatBackhaulDateTime(
                    rec.estimated_return_schedule.estimated_return_departure_at
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Est. Kedatangan Balik
                </dt>
                <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                  {formatBackhaulDateTime(
                    rec.estimated_return_schedule.estimated_return_arrival_at
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Turnaround · Durasi · Slack
                </dt>
                <dd className="mt-0.5 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {formatHoursValue(turnaroundHours)} ·{" "}
                  {formatHoursValue(returnDurationHours)} ·{" "}
                  {formatHoursValue(deadlineSlackHours)}
                </dd>
              </div>
            </dl>
            <p className="mt-3 rounded-lg bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
              Catatan Estimasi: {proxyNote}
            </p>
          </section>

          {/* AI Score Metadata */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Informasi Skor AI ({rec.scoring_semantics})
            </h3>
            <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Skor Kesesuaian AI
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-50">
                  {formatNormalizedScore(rec.opportunity_suitability_score)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-zinc-500 dark:text-zinc-400">Versi Model</dt>
                <dd className="mt-0.5 break-words font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {rec.model_version}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-zinc-500 dark:text-zinc-400">Tipe Model</dt>
                <dd className="mt-0.5 break-words font-mono text-zinc-900 dark:text-zinc-100">
                  {rec.model_type || "-"}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Semantik Target
                </dt>
                <dd className="mt-0.5 break-words font-mono text-zinc-900 dark:text-zinc-100">
                  {rec.target_semantics || rec.dataset_type}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
              {rec.target_semantics === "simulated_operational_suitability"
                ? "Skor berasal dari target sintetis simulated_operational_suitability. Nilai ini hanya membantu pengurutan relatif dalam model versi yang sama dan bukan probabilitas booking nyata atau prediksi keuntungan."
                : "Skor berasal dari dataset sintetis. Nilai ini bukan probabilitas booking nyata, bukan prediksi profit, dan tidak boleh dibandingkan langsung lintas versi model berbeda."}
            </p>
          </section>

          {/* Operational Risk Evidence */}
          <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Bukti Risiko Operasional Deterministik
              </h3>
              {evaluatedRiskFlags && (
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  risk_flag_version: {rec.risk_flag_version || "1.0.0"} · total:{" "}
                  {rec.risk_flags.length}
                </span>
              )}
            </div>

            {!evaluatedRiskFlags ? (
              <p className="mt-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                Model versi {rec.model_version} tidak menyediakan evaluasi flag
                risiko operasional independen.
              </p>
            ) : rec.risk_flags.length === 0 ? (
              <p className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                Tidak ada peringatan risiko operasional yang terpicu oleh aturan
                deterministik V3B pada kandidat ini.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {rec.risk_flags.map((flag, idx) => {
                  const sevMeta = getOperationalRiskSeverityMeta(flag.severity);
                  const evidenceEntries = Object.entries(flag.evidence || {});
                  const thresholdEntries = Object.entries(flag.threshold || {});

                  return (
                    <div
                      key={`${rec.recommendation_id}-evidence-${flag.code}-${idx}`}
                      className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${sevMeta.className}`}
                          >
                            {sevMeta.label}
                          </span>
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {flag.title}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {flag.code}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                        {flag.description}
                      </p>

                      <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                        <RiskKeyValuePanel
                          heading="Evidence (Nilai Aktual)"
                          entries={evidenceEntries}
                        />
                        <RiskKeyValuePanel
                          heading="Threshold (Ambang Batas)"
                          entries={thresholdEntries}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Actions */}
          <section className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50">
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
              Menandai rekomendasi sebagai <strong>Diterima</strong> hanya
              mencatat keputusan evaluasi rekomendasi dan <strong>tidak</strong>{" "}
              secara otomatis membuat booking operasional atau mengalokasikan
              kapasitas kendaraan.
            </div>

            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Dibuat / diperbarui: {formatBackhaulDateTime(rec.generated_at)}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {rec.status === "suggested" && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onUpdateStatus(rec.recommendation_id, "viewed")
                    }
                    className="min-h-11 cursor-pointer rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 dark:border-slate-700 dark:bg-zinc-900 dark:text-slate-200 dark:hover:bg-zinc-800"
                  >
                    Tandai Dilihat
                  </button>
                )}

                {!isLocked && rec.status !== "accepted" && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onUpdateStatus(rec.recommendation_id, "accepted")
                    }
                    className="min-h-11 cursor-pointer rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
                  >
                    {isUpdatingStatus ? "Menyimpan..." : "Tandai Diterima"}
                  </button>
                )}

                {!isLocked && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onUpdateStatus(rec.recommendation_id, "dismissed")
                    }
                    className="min-h-11 cursor-pointer rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Abaikan
                  </button>
                )}

                {isLocked && (
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    Status &lsquo;{rec.status}&rsquo; terkunci oleh aturan
                    backend.
                  </span>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
