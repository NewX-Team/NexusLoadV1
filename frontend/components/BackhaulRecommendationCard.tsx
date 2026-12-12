"use client";

import {
  formatBackhaulDateTime,
  formatHoursValue,
  formatNormalizedScore,
  getDeadlineSlackHours,
  getTurnaroundHours,
  hasEvaluatedRiskFlags,
  type AllowedBackhaulStatusTransition,
  type BackhaulRecommendationItem,
} from "@/lib/api/backhaul";
import { BackhaulStatusBadge } from "@/components/BackhaulStatusBadge";
import { OperationalRiskBadge } from "@/components/OperationalRiskBadge";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";

interface BackhaulRecommendationCardProps {
  recommendation: BackhaulRecommendationItem;
  isUpdatingStatus: boolean;
  onOpenDetail: (recommendation: BackhaulRecommendationItem) => void;
  onQuickUpdateStatus: (
    recommendationId: string,
    nextStatus: AllowedBackhaulStatusTransition
  ) => void;
}

export function BackhaulRecommendationCard({
  recommendation: rec,
  isUpdatingStatus,
  onOpenDetail,
  onQuickUpdateStatus,
}: BackhaulRecommendationCardProps) {
  const turnaroundHours = getTurnaroundHours(rec);
  const deadlineSlackHours = getDeadlineSlackHours(rec);
  const isLocked = rec.status === "dismissed" || rec.status === "expired";
  const canAcceptOrDismiss = !isLocked && !isUpdatingStatus;
  const evaluatedRiskFlags = hasEvaluatedRiskFlags(rec);
  const scorePercentWidth = Math.max(
    0,
    Math.min(100, Math.round(rec.opportunity_suitability_score * 100))
  );

  return (
    <article className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700">
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-12 lg:items-start">
        {/* Left: Route, Vehicle, Shipment & Schedule */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Peringkat #{rec.rank}
            </span>
            <BackhaulStatusBadge status={rec.status} />
            <span className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              Model v{rec.model_version}
            </span>
          </div>

          {/* Route Summary */}
          <div className="grid gap-3 rounded-xl border border-zinc-100 bg-zinc-50/70 p-3.5 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-950/50">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Perjalanan Awal (Trip 1)
              </p>
              <p className="mt-1 break-words text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {rec.first_trip_origin} → {rec.first_trip_destination}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Berangkat: {formatBackhaulDateTime(rec.first_trip_schedule.planned_departure_at)}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Est. Tiba: {formatBackhaulDateTime(rec.first_trip_schedule.planned_arrival_at)}
              </p>
            </div>

            <div className="min-w-0 border-t border-zinc-200/80 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-3.5 dark:border-zinc-800">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Potensi Rute Balik (Backhaul)
              </p>
              <p className="mt-1 break-words text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                {rec.estimated_return_origin} → {rec.estimated_return_destination}
              </p>
              <p className="mt-0.5 break-words text-xs text-zinc-600 dark:text-zinc-300">
                Pengirim:{" "}
                <span className="font-medium">{rec.requester_company_name}</span>
              </p>
            </div>
          </div>

          {/* Vehicle & Shipment Facts */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Armada & Inspeksi
                </p>
                <InspectionStatusBadge status={rec.vehicle.inspection_status} />
              </div>
              <p className="mt-1.5 break-words text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <span className="font-mono">{rec.vehicle.plate_number}</span> ·{" "}
                {rec.vehicle.vehicle_type}
              </p>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                Kapasitas Maks: {rec.vehicle.max_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                {rec.vehicle.max_volume_m3.toLocaleString("id-ID")} m³
              </p>
            </div>

            <div className="min-w-0 rounded-xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
              <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Muatan & Jadwal Pengiriman
              </p>
              <p className="mt-1.5 break-words text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {rec.shipment.cargo_type} ·{" "}
                {rec.shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                {rec.shipment.volume_m3.toLocaleString("id-ID")} m³
              </p>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                Pref. Kendaraan:{" "}
                {rec.shipment.required_vehicle_type || "Tidak disyaratkan"}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Pickup: {formatBackhaulDateTime(rec.shipment.pickup_scheduled_at)}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Batas Kirim: {formatBackhaulDateTime(rec.shipment.delivery_deadline_at)}
              </p>
            </div>
          </div>

          {/* Schedule Estimates */}
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-zinc-100 bg-zinc-50/50 px-3.5 py-2.5 text-xs sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-950/40">
            <div>
              <span className="text-zinc-500 dark:text-zinc-400">
                Est. Turnaround:{" "}
              </span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {formatHoursValue(turnaroundHours)}
              </span>
            </div>
            <div>
              <span className="text-zinc-500 dark:text-zinc-400">
                Est. Tiba Balik:{" "}
              </span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {formatBackhaulDateTime(
                  rec.estimated_return_schedule.estimated_return_arrival_at
                )}
              </span>
            </div>
            <div>
              <span className="text-zinc-500 dark:text-zinc-400">
                Sisa Slack Deadline:{" "}
              </span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {formatHoursValue(deadlineSlackHours)}
              </span>
            </div>
          </div>

          {/* Operational Risk Flags — strictly independent from AI score */}
          <div className="rounded-xl border border-zinc-200/90 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Peringatan Risiko Operasional
              </p>
              {evaluatedRiskFlags && (
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  Flag v{rec.risk_flag_version || "1.0.0"} ·{" "}
                  {rec.risk_flags.length} flag
                </span>
              )}
            </div>

            {!evaluatedRiskFlags ? (
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                Informasi flag risiko tidak tersedia pada model ini (model v
                {rec.model_version}).
              </p>
            ) : rec.risk_flags.length === 0 ? (
              <p className="mt-2 inline-flex max-w-full items-center rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium whitespace-normal leading-snug text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800">
                Tidak ada peringatan risiko yang terdeteksi oleh evaluasi model
                ini
              </p>
            ) : (
              <div className="mt-2.5 flex min-w-0 flex-wrap gap-2">
                {rec.risk_flags.map((flag, idx) => (
                  <OperationalRiskBadge
                    key={`${rec.recommendation_id}-${flag.code}-${idx}`}
                    flag={flag}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Neutral AI Score Presentation & Actions */}
        <div className="flex min-w-0 flex-col justify-between gap-4 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-4 lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-950/50">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Skor Kesesuaian AI
              </p>
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                v{rec.model_version}
              </span>
            </div>

            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {formatNormalizedScore(rec.opportunity_suitability_score)}
            </p>

            {/* Neutral blue/slate progress indicator */}
            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                style={{ width: `${scorePercentWidth}%` }}
              />
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
              {rec.target_semantics === "simulated_operational_suitability"
                ? "Berdasarkan simulated_operational_suitability dari dataset sintetis. Bukan probabilitas booking nyata maupun estimasi profit."
                : "Skor kesesuaian peluang dari dataset sintetis. Bukan probabilitas booking nyata maupun jaminan keberhasilan."}
            </p>

            {rec.warnings && rec.warnings.length > 0 && (
              <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                {rec.warnings.join(" ")}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-zinc-200/80 pt-3.5 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => onOpenDetail(rec)}
              className="min-h-11 w-full cursor-pointer rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 sm:min-h-0 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Lihat Detail & Bukti Risiko
            </button>

            {!isLocked && (
              <div className="grid grid-cols-2 gap-2">
                {rec.status !== "accepted" && (
                  <button
                    type="button"
                    disabled={!canAcceptOrDismiss}
                    onClick={() =>
                      onQuickUpdateStatus(rec.recommendation_id, "accepted")
                    }
                    className="min-h-11 cursor-pointer rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                  >
                    Tandai Diterima
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canAcceptOrDismiss}
                  onClick={() =>
                    onQuickUpdateStatus(rec.recommendation_id, "dismissed")
                  }
                  className={`min-h-11 cursor-pointer rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 ${
                    rec.status === "accepted" ? "col-span-2" : ""
                  }`}
                >
                  Abaikan
                </button>
              </div>
            )}

            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {isLocked
                ? `Status '${rec.status}' terkunci dan tidak dapat diubah.`
                : "Diperbarui: " + formatBackhaulDateTime(rec.generated_at)}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
