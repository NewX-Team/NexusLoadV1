"use client";

import Link from "next/link";
import { ChevronDown, X } from "lucide-react";
import {
  formatBackhaulDateTime,
  getDeadlineSlackHours,
  getReturnDurationHours,
  getTurnaroundHours,
  hasEvaluatedRiskFlags,
  type AllowedBackhaulStatusTransition,
  type BackhaulRecommendationItem,
} from "@/lib/api/backhaul";
import {
  formatCapacityPercent,
  formatHoursHuman,
  formatInspectionStatusHuman,
  formatRecommendationStatusHuman,
  formatSuitabilityScore100,
  formatTargetSemanticsHuman,
  getCapacityUtilizationRatios,
  getHumanFieldLabel,
  humanizeOperationalRiskFlag,
} from "@/lib/backhaul/humanize";
import { BackhaulStatusBadge } from "@/components/BackhaulStatusBadge";
import { getOperationalRiskSeverityMeta } from "@/components/OperationalRiskBadge";
import { TripStatusBadge } from "@/components/TripStatusBadge";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";
import {
  ConsoleAlert,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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

function RawTechnicalKeyValuePanel({
  heading,
  entries,
}: {
  heading: string;
  entries: Array<[string, unknown]>;
}) {
  return (
    <div className="min-w-0 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/68">
        {heading}
      </p>
      <dl className="mt-1.5 space-y-1.5 text-[11px]">
        {entries.length > 0 ? (
          entries.map(([k, v]) => (
            <div
              key={k}
              className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-2"
            >
              <dt className="min-w-0 shrink-0 break-words font-mono text-[#18324B]/64">
                {k}
              </dt>
              <dd className="min-w-0 break-words [overflow-wrap:anywhere] font-mono font-semibold text-[#18324B] sm:text-right">
                {formatRecordValue(v)}
              </dd>
            </div>
          ))
        ) : (
          <p className="text-[#18324B]/45">-</p>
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

  const { weightRatio, volumeRatio } = getCapacityUtilizationRatios(rec);
  const inspectionMeta = formatInspectionStatusHuman(
    rec.vehicle.inspection_status
  );

  const scorePercentWidth = Math.max(
    0,
    Math.min(100, Math.round(rec.opportunity_suitability_score * 100))
  );

  const rawFeatureEntries: Array<[string, unknown]> = [
    ["weight_utilization_ratio", rec.explanation?.weight_utilization_ratio ?? rec.features?.weight_utilization_ratio],
    ["volume_utilization_ratio", rec.explanation?.volume_utilization_ratio ?? rec.features?.volume_utilization_ratio],
    ["turnaround_time_hours", turnaroundHours],
    ["pickup_to_departure_buffer_hours", rec.explanation?.pickup_to_departure_buffer_hours ?? rec.features?.pickup_to_departure_buffer_hours ?? rec.estimated_return_schedule.pickup_buffer_assumption_hours],
    ["estimated_return_duration_hours", returnDurationHours],
    ["delivery_deadline_slack_hours", deadlineSlackHours],
    ["has_vehicle_preference", rec.explanation?.has_vehicle_preference ?? rec.features?.has_vehicle_preference],
    ["vehicle_inspection_status", rec.explanation?.vehicle_inspection_status ?? rec.features?.vehicle_inspection_status ?? rec.vehicle.inspection_status],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backhaul-detail-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BackhaulStatusBadge status={rec.status} />
              <span className="rounded-[4px] border border-[#18324B]/24 bg-[#ECE7DA] px-2 py-0.5 font-mono text-xs font-semibold text-[#18324B]">
                Urutan #{rec.rank}
              </span>
            </div>
            <h2
              id="backhaul-detail-title"
              className="mt-2 break-words text-xl font-bold text-[#18324B]"
            >
              {rec.estimated_return_origin} → {rec.estimated_return_destination}
            </h2>
            <p className="mt-1 break-words text-xs text-[#18324B]/70">
              Perjalanan awal: {rec.first_trip_origin} →{" "}
              {rec.first_trip_destination} · Pengirim muatan:{" "}
              <strong className="text-[#18324B]">
                {rec.requester_company_name}
              </strong>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
            aria-label="Tutup modal detail rekomendasi"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {actionFeedback && (
            <ConsoleAlert
              tone={actionFeedback.type === "success" ? "success" : "error"}
            >
              {actionFeedback.message}
            </ConsoleAlert>
          )}

          {/* A. PENILAIAN KECOCOKAN */}
          <section className="rounded-[6px] border border-[#18324B]/18 bg-[#ECE7DA]/45 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]">
              A. Penilaian kecocokan
            </p>
            <p className="mt-0.5 text-xs text-[#18324B]/74">
              Seberapa sesuai peluang ini menurut model Nexus Load?
            </p>

            <div className="mt-3 flex flex-wrap items-baseline gap-2">
              <span className="text-xs font-semibold text-[#18324B]/78">
                Skor kecocokan:
              </span>
              <span className="font-mono text-2xl font-bold tabular-nums text-[#18324B]">
                {formatSuitabilityScore100(rec.opportunity_suitability_score)}
              </span>
              <span className="text-xs font-medium text-[#18324B]/68">
                dari 100
              </span>
            </div>

            <div
              className="mt-2 h-2 w-full max-w-sm overflow-hidden rounded-[2px] border border-[#18324B]/18 bg-[#FBF9F4]"
              aria-hidden="true"
            >
              <div
                className="h-full bg-[#18324B]"
                style={{ width: `${scorePercentWidth}%` }}
              />
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#18324B]/80">
              Skor ini menunjukkan tingkat kecocokan peluang menurut model Nexus
              Load. Skor yang lebih tinggi menunjukkan kecocokan yang lebih baik
              dibanding kandidat lain pada versi model yang sama.
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#18324B]/66">
              Dihitung menggunakan model yang dilatih dari data simulasi —
              bukan probabilitas booking nyata dan bukan perkiraan keuntungan.
            </p>

            {rec.warnings && rec.warnings.length > 0 && (
              <ConsoleAlert tone="warning" className="mt-3 text-xs">
                {rec.warnings.join(" ")}
              </ConsoleAlert>
            )}
          </section>

          {/* B. PEMERIKSAAN OPERASIONAL */}
          <section className="rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9A4B28]">
              B. Pemeriksaan operasional
            </p>
            <h3 className="mt-0.5 text-sm font-bold text-[#18324B]">
              Apa yang perlu diperhatikan?
            </h3>
            <p className="text-xs text-[#18324B]/70">
              Apakah terdapat kondisi yang perlu diperhatikan sebelum peluang
              digunakan? Hasil ini berasal dari aturan operasional deterministik,
              terpisah dari skor model kecocokan.
            </p>

            {!evaluatedRiskFlags ? (
              <p className="mt-3 rounded-[4px] border border-[#18324B]/16 bg-[#ECE7DA]/55 px-3 py-2.5 text-xs text-[#18324B]/78">
                Pemeriksaan peringatan operasional tidak tersedia pada versi
                analisis ini.
              </p>
            ) : rec.risk_flags.length === 0 ? (
              <p className="mt-3 rounded-[4px] border border-[#18324B]/24 bg-[#18324B]/8 px-3 py-2.5 text-xs font-medium text-[#18324B]">
                Tidak ada kondisi khusus yang perlu diperhatikan dari
                pemeriksaan operasional pada kandidat ini.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {rec.risk_flags.map((flag, idx) => {
                  const humanFlag = humanizeOperationalRiskFlag(flag);
                  const sevMeta = getOperationalRiskSeverityMeta(flag.severity);

                  return (
                    <div
                      key={`${rec.recommendation_id}-human-${flag.code}-${idx}`}
                      className="min-w-0 rounded-[6px] border border-[#18324B]/18 bg-[#ECE7DA]/38 p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${sevMeta.className}`}
                        >
                          {humanFlag.severityLabel}
                        </span>
                        <h4 className="min-w-0 break-words text-sm font-bold text-[#18324B]">
                          {humanFlag.title}
                        </h4>
                      </div>

                      <p className="mt-1.5 text-xs leading-relaxed text-[#18324B]/85">
                        {humanFlag.description}
                      </p>

                      {humanFlag.note && (
                        <p className="mt-1 text-xs font-medium text-[#18324B]/78">
                          {humanFlag.note}
                        </p>
                      )}

                      <div className="mt-3 grid min-w-0 gap-3 border-t border-[#18324B]/12 pt-3 sm:grid-cols-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/70">
                            Bukti pemeriksaan
                          </p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#18324B]/85">
                            {humanFlag.evidenceItems.map((line) => (
                              <li key={line}>{line}</li>
                            ))}
                          </ul>
                        </div>

                        {humanFlag.thresholdItems.length > 0 && (
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/70">
                              Kapan tingkat peringatan menjadi lebih tinggi?
                            </p>
                            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#18324B]/80">
                              {humanFlag.thresholdItems.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Route + Vehicle + Cargo */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/35 p-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/70">
                Informasi rute dan kendaraan
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div>
                  <dt className="text-[#18324B]/62">Perjalanan awal</dt>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-semibold text-[#18324B]">
                    <span>
                      {rec.first_trip_origin} → {rec.first_trip_destination}
                    </span>
                    <TripStatusBadge status={rec.first_trip_schedule.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">Rute perjalanan balik</dt>
                  <dd className="mt-0.5 font-semibold text-[#18324B]">
                    {rec.estimated_return_origin} →{" "}
                    {rec.estimated_return_destination}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">
                    Kendaraan & kondisi hasil inspeksi kendaraan
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2 text-[#18324B]">
                    <span className="font-mono font-semibold">
                      {rec.vehicle.plate_number}
                    </span>
                    <span>({rec.vehicle.vehicle_type})</span>
                    <InspectionStatusBadge status={rec.vehicle.inspection_status} />
                  </dd>
                  <p className="mt-1 text-[11px] text-[#18324B]/68">
                    {inspectionMeta.helper}
                  </p>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">
                    Kapasitas maksimal kendaraan
                  </dt>
                  <dd className="mt-0.5 font-mono font-medium text-[#18324B]">
                    {rec.vehicle.max_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                    {rec.vehicle.max_volume_m3.toLocaleString("id-ID")} m³
                  </dd>
                </div>
              </dl>
            </section>

            <section className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/35 p-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/70">
                Informasi muatan & penggunaan kapasitas
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div>
                  <dt className="text-[#18324B]/62">Perusahaan pengirim</dt>
                  <dd className="mt-0.5 break-words font-semibold text-[#18324B]">
                    {rec.requester_company_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">
                    Jenis muatan & kebutuhan jenis kendaraan
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#18324B]">
                    {rec.shipment.cargo_type} ·{" "}
                    {rec.shipment.required_vehicle_type || "Tidak disyaratkan"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">Berat & volume muatan</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                    {rec.shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                    {rec.shipment.volume_m3.toLocaleString("id-ID")} m³
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">Penggunaan kapasitas</dt>
                  <dd className="mt-0.5 text-[#18324B]">
                    Penggunaan kapasitas berat:{" "}
                    <strong className="font-mono">
                      {formatCapacityPercent(weightRatio)}
                    </strong>{" "}
                    · Penggunaan kapasitas volume:{" "}
                    <strong className="font-mono">
                      {formatCapacityPercent(volumeRatio)}
                    </strong>
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Schedule */}
          <section className="rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/70">
              Jadwal & perkiraan waktu perjalanan
            </h3>
            <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-[#18324B]/62">Jadwal penjemputan</dt>
                <dd className="mt-0.5 font-medium text-[#18324B]">
                  {formatBackhaulDateTime(rec.shipment.pickup_scheduled_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">Batas pengiriman</dt>
                <dd className="mt-0.5 font-medium text-[#18324B]">
                  {formatBackhaulDateTime(rec.shipment.delivery_deadline_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">
                  Jeda waktu sebelum keberangkatan
                </dt>
                <dd className="mt-0.5 font-medium text-[#18324B]">
                  {formatHoursHuman(
                    rec.estimated_return_schedule.pickup_buffer_assumption_hours
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">
                  Perkiraan berangkat kembali
                </dt>
                <dd className="mt-0.5 font-medium text-[#18324B]">
                  {formatBackhaulDateTime(
                    rec.estimated_return_schedule.estimated_return_departure_at
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">Perkiraan tiba kembali</dt>
                <dd className="mt-0.5 font-medium text-[#18324B]">
                  {formatBackhaulDateTime(
                    rec.estimated_return_schedule.estimated_return_arrival_at
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">
                  Durasi, waktu persiapan, & sisa waktu
                </dt>
                <dd className="mt-0.5 font-medium text-[#18324B]">
                  Durasi {formatHoursHuman(returnDurationHours)} · Persiapan{" "}
                  {formatHoursHuman(turnaroundHours)} · Sisa waktu{" "}
                  {formatHoursHuman(deadlineSlackHours)}
                </dd>
              </div>
            </dl>
            <p className="mt-3 rounded-[4px] border border-[#18324B]/12 bg-[#ECE7DA]/60 px-3 py-2 text-[11px] text-[#18324B]/74">
              Perkiraan durasi menggunakan jadwal perjalanan awal sebagai acuan.
              Ini bukan data waktu tempuh aktual perjalanan balik.
            </p>
          </section>

          {/* Actions */}
          <section className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4">
            <ConsoleAlert tone="info" className="text-xs">
              Menandai tertarik belum membuat booking. Untuk melanjutkan
              transaksi, proses booking dilakukan melalui{" "}
              <Link
                href="/dashboard/bookings"
                className="font-semibold underline hover:text-[#9A4B28]"
              >
                menu Booking
              </Link>
              .
            </ConsoleAlert>

            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#18324B]/68">
                Terakhir diperbarui:{" "}
                {formatBackhaulDateTime(rec.generated_at)}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {rec.status === "suggested" && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onUpdateStatus(rec.recommendation_id, "viewed")
                    }
                    className={`${consoleSecondaryBtnClass} min-h-11 text-xs sm:min-h-0`}
                  >
                    Tandai sudah dilihat
                  </button>
                )}

                {!isLocked && rec.status !== "accepted" && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onUpdateStatus(rec.recommendation_id, "accepted")
                    }
                    className="min-h-11 cursor-pointer rounded-[6px] border border-[#C8754D] bg-[#C8754D] px-3.5 py-2 text-xs font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B3623B] disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
                  >
                    {isUpdatingStatus ? "Menyimpan..." : "Saya tertarik"}
                  </button>
                )}

                {!isLocked && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onUpdateStatus(rec.recommendation_id, "dismissed")
                    }
                    className={`${consoleSecondaryBtnClass} min-h-11 text-xs sm:min-h-0`}
                  >
                    Abaikan
                  </button>
                )}

                {isLocked && (
                  <span className="text-xs font-medium text-[#18324B]/72">
                    Status{" "}
                    <strong>
                      {formatRecommendationStatusHuman(rec.status).toLowerCase()}
                    </strong>{" "}
                    dikunci oleh aturan sistem.
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Collapsible Advanced Technical Transparency Section */}
          <details className="rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4]">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold text-[#18324B] select-none hover:bg-[#ECE7DA]/45 sm:min-h-0">
              <span>Informasi teknis analisis</span>
              <span className="flex items-center gap-1.5 font-normal text-[#18324B]/65">
                <span>Detail model, nilai presisi & data mentah</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </summary>

            <div className="space-y-4 border-t border-[#18324B]/14 p-4 text-xs">
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-[#18324B]/62">Versi model</dt>
                  <dd className="mt-0.5 break-words font-mono font-semibold text-[#18324B]">
                    {rec.model_version}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[#18324B]/62">Jenis model</dt>
                  <dd className="mt-0.5 break-words font-mono text-[#18324B]">
                    {rec.model_type || "-"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[#18324B]/62">Dataset pelatihan</dt>
                  <dd className="mt-0.5 break-words text-[#18324B]">
                    {formatTargetSemanticsHuman(
                      rec.target_semantics,
                      rec.dataset_type
                    )}{" "}
                    <span className="font-mono text-[11px] text-[#18324B]/65">
                      ({rec.target_semantics || rec.dataset_type})
                    </span>
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[#18324B]/62">Nilai presisi skor (0–1)</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                    {typeof rec.opportunity_suitability_score === "number"
                      ? rec.opportunity_suitability_score.toFixed(4)
                      : "-"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[#18324B]/62">
                    Versi aturan evaluasi risiko
                  </dt>
                  <dd className="mt-0.5 font-mono text-[#18324B]">
                    {rec.risk_flag_version || "-"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[#18324B]/62">Semantik skor</dt>
                  <dd className="mt-0.5 break-words font-mono text-[#18324B]">
                    {rec.scoring_semantics}
                  </dd>
                </div>
              </dl>

              <div className="min-w-0 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/35 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/70">
                  Nilai fitur kandidat (input model & evaluator)
                </p>
                <dl className="mt-2 space-y-1.5 text-[11px]">
                  {rawFeatureEntries.map(([key, val]) => (
                    <div
                      key={key}
                      className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-2"
                    >
                      <dt className="min-w-0 break-words text-[#18324B]/75">
                        {getHumanFieldLabel(key)}{" "}
                        <span className="font-mono text-[10px] text-[#18324B]/55">
                          ({key})
                        </span>
                      </dt>
                      <dd className="min-w-0 break-words font-mono font-semibold text-[#18324B] sm:text-right">
                        {formatRecordValue(val)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {evaluatedRiskFlags && rec.risk_flags.length > 0 && (
                <div className="space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/70">
                    Detail aturan & bukti mentah per flag internal
                  </p>
                  {rec.risk_flags.map((flag, idx) => (
                    <div
                      key={`${rec.recommendation_id}-raw-${flag.code}-${idx}`}
                      className="min-w-0 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/35 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-semibold text-[#18324B]">
                          {flag.code}
                        </span>
                        <span className="font-mono text-[#18324B]/65">
                          severity: {flag.severity} · flag_version:{" "}
                          {flag.flag_version}
                        </span>
                      </div>
                      <div className="mt-2 grid min-w-0 gap-2.5 sm:grid-cols-2">
                        <RawTechnicalKeyValuePanel
                          heading="Evidence (Mentah)"
                          entries={Object.entries(flag.evidence || {})}
                        />
                        <RawTechnicalKeyValuePanel
                          heading="Threshold (Mentah)"
                          entries={Object.entries(flag.threshold || {})}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

            </div>
          </details>

          <div className="flex justify-end border-t border-[#18324B]/14 pt-4">
            <button
              type="button"
              onClick={onClose}
              className={consolePrimaryBtnClass}
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
