"use client";

import Link from "next/link";
import {
  formatBackhaulDateTime,
  getDeadlineSlackHours,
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
  getCapacityUtilizationRatios,
} from "@/lib/backhaul/humanize";
import { BackhaulStatusBadge } from "@/components/BackhaulStatusBadge";
import { OperationalRiskBadge } from "@/components/OperationalRiskBadge";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";
import {
  ConsoleAlert,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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
  const { weightRatio, volumeRatio } = getCapacityUtilizationRatios(rec);
  const inspectionMeta = formatInspectionStatusHuman(
    rec.vehicle.inspection_status
  );

  const isLocked = rec.status === "dismissed" || rec.status === "expired";
  const canAcceptOrDismiss = !isLocked && !isUpdatingStatus;
  const evaluatedRiskFlags = hasEvaluatedRiskFlags(rec);
  const scorePercentWidth = Math.max(
    0,
    Math.min(100, Math.round(rec.opportunity_suitability_score * 100))
  );

  return (
    <article
      className={`${consolePanelClass} min-w-0 overflow-hidden transition-colors hover:border-[#18324B]/32`}
    >
      {/* 1. Rute perjalanan balik + 2. Status rekomendasi */}
      <div className="flex flex-col gap-3 border-b border-[#18324B]/14 bg-[#ECE7DA]/45 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9A4B28]">
            Peluang rute perjalanan balik
          </p>
          <h3 className="mt-0.5 break-words text-lg font-bold tracking-tight text-[#18324B]">
            {rec.estimated_return_origin} → {rec.estimated_return_destination}
          </h3>
          <p className="mt-0.5 break-words text-xs text-[#18324B]/74">
            Dari perjalanan awal:{" "}
            <span className="font-semibold text-[#18324B]">
              {rec.first_trip_origin} → {rec.first_trip_destination}
            </span>{" "}
            · Pengirim muatan:{" "}
            <span className="font-semibold text-[#18324B]">
              {rec.requester_company_name}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="rounded-[4px] border border-[#18324B]/24 bg-[#FBF9F4] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#18324B]">
            Urutan #{rec.rank}
          </span>
          <BackhaulStatusBadge status={rec.status} />
        </div>
      </div>

      {/* Main Split: Left = Operational facts + Section B | Right = Section A Score + Actions */}
      <div className="grid min-w-0 lg:grid-cols-12 lg:divide-x lg:divide-[#18324B]/14">
        {/* Left Column */}
        <div className="min-w-0 divide-y divide-[#18324B]/12 p-5 lg:col-span-7">
          {/* 4. Kendaraan & hasil inspeksi + 5. Informasi muatan */}
          <div className="grid gap-5 pb-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/64">
                Kendaraan & hasil inspeksi
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-[#18324B]">
                  <span className="font-mono">{rec.vehicle.plate_number}</span>{" "}
                  · {rec.vehicle.vehicle_type}
                </p>
                <InspectionStatusBadge status={rec.vehicle.inspection_status} />
              </div>
              <p className="text-xs text-[#18324B]/76">
                Kapasitas maks:{" "}
                <span className="font-mono font-medium text-[#18324B]">
                  {rec.vehicle.max_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                  {rec.vehicle.max_volume_m3.toLocaleString("id-ID")} m³
                </span>
              </p>
              <p className="text-[11px] leading-relaxed text-[#18324B]/68">
                {inspectionMeta.helper}
              </p>
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/64">
                Informasi muatan
              </p>
              <p className="break-words text-sm font-bold text-[#18324B]">
                {rec.shipment.cargo_type} ·{" "}
                <span className="font-mono">
                  {rec.shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                  {rec.shipment.volume_m3.toLocaleString("id-ID")} m³
                </span>
              </p>
              <p className="text-xs text-[#18324B]/78">
                Penggunaan kapasitas:{" "}
                <strong className="font-mono text-[#18324B]">
                  {formatCapacityPercent(weightRatio)}
                </strong>{" "}
                berat ·{" "}
                <strong className="font-mono text-[#18324B]">
                  {formatCapacityPercent(volumeRatio)}
                </strong>{" "}
                volume
              </p>
              <p className="text-xs text-[#18324B]/70">
                Kebutuhan jenis kendaraan:{" "}
                {rec.shipment.required_vehicle_type || "Tidak disyaratkan"}
              </p>
            </div>
          </div>

          {/* 6. Jadwal penjemputan & deadline */}
          <div className="py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/64">
              Jadwal penjemputan dan batas pengiriman
            </p>
            <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[#18324B]/62">Jadwal penjemputan</dt>
                <dd className="font-medium text-[#18324B]">
                  {formatBackhaulDateTime(rec.shipment.pickup_scheduled_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">Batas pengiriman</dt>
                <dd className="font-medium text-[#18324B]">
                  {formatBackhaulDateTime(rec.shipment.delivery_deadline_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">
                  Waktu persiapan perjalanan balik
                </dt>
                <dd className="font-medium text-[#18324B]">
                  {formatHoursHuman(turnaroundHours)}
                </dd>
              </div>
              <div>
                <dt className="text-[#18324B]/62">
                  Sisa waktu sebelum batas pengiriman
                </dt>
                <dd className="font-medium text-[#18324B]">
                  {formatHoursHuman(deadlineSlackHours)}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] text-[#18324B]/64">
              Perkiraan durasi menggunakan jadwal perjalanan awal sebagai acuan.
              Ini bukan data waktu tempuh aktual perjalanan balik.
            </p>
          </div>

          {/* 7. B. PEMERIKSAAN OPERASIONAL */}
          <div className="pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9A4B28]">
              B. Pemeriksaan operasional
            </p>
            <h4 className="mt-0.5 text-sm font-bold text-[#18324B]">
              Apa yang perlu diperhatikan?
            </h4>
            <p className="text-[11px] text-[#18324B]/68">
              Apakah terdapat kondisi yang perlu diperhatikan sebelum peluang
              digunakan? (Pemeriksaan aturan operasional terpisah dari skor AI)
            </p>

            {!evaluatedRiskFlags ? (
              <p className="mt-2.5 rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA]/65 px-3 py-2 text-xs text-[#18324B]/78">
                Pemeriksaan peringatan operasional tidak tersedia pada versi
                analisis ini.
              </p>
            ) : rec.risk_flags.length === 0 ? (
              <p className="mt-2.5 rounded-[4px] border border-[#18324B]/24 bg-[#18324B]/6 px-3 py-2 text-xs font-medium text-[#18324B]">
                Tidak ada kondisi khusus yang perlu diperhatikan dari
                pemeriksaan operasional.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {rec.risk_flags.map((flag, idx) => (
                  <OperationalRiskBadge
                    key={`${rec.recommendation_id}-${flag.code}-${idx}`}
                    flag={flag}
                    showDescription
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: 3. A. PENILAIAN KECOCOKAN + 8. Tindakan pengguna */}
        <div className="flex min-w-0 flex-col justify-between gap-5 border-t border-[#18324B]/14 bg-[#ECE7DA]/35 p-5 lg:col-span-5 lg:border-t-0">
          <div className="space-y-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]">
                A. Penilaian kecocokan
              </p>
              <p className="mt-0.5 text-xs text-[#18324B]/72">
                Seberapa sesuai peluang ini menurut model Nexus Load?
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#18324B]/75">
                Skor kecocokan
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-3xl font-bold tabular-nums text-[#18324B]">
                  {formatSuitabilityScore100(rec.opportunity_suitability_score)}
                </span>
                <span className="text-sm font-medium text-[#18324B]/68">
                  dari 100
                </span>
              </div>

              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-[2px] border border-[#18324B]/18 bg-[#FBF9F4]"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-[#18324B]"
                  style={{ width: `${scorePercentWidth}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5 text-[11px] leading-relaxed text-[#18324B]/74">
              <p>
                Skor ini menunjukkan tingkat kecocokan peluang menurut model
                Nexus Load. Skor yang lebih tinggi menunjukkan kecocokan yang
                lebih baik dibanding kandidat lain pada versi model yang sama.
              </p>
              <p className="text-[#18324B]/64">
                Dihitung menggunakan model yang dilatih dari data simulasi —
                bukan probabilitas booking nyata dan bukan perkiraan keuntungan.
              </p>
            </div>

            {rec.warnings && rec.warnings.length > 0 && (
              <ConsoleAlert tone="warning" className="text-xs">
                {rec.warnings.join(" ")}
              </ConsoleAlert>
            )}
          </div>

          <div className="space-y-2.5 border-t border-[#18324B]/14 pt-4">
            <button
              type="button"
              onClick={() => onOpenDetail(rec)}
              className={`${consolePrimaryBtnClass} min-h-11 w-full text-xs sm:min-h-0`}
            >
              Lihat detail & alasan
            </button>

            {!isLocked && (
              <div className="flex flex-wrap gap-2">
                {rec.status === "suggested" && (
                  <button
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() =>
                      onQuickUpdateStatus(rec.recommendation_id, "viewed")
                    }
                    className={`${consoleSecondaryBtnClass} min-h-11 flex-1 text-xs sm:min-h-0`}
                  >
                    Tandai sudah dilihat
                  </button>
                )}

                {rec.status !== "accepted" && (
                  <button
                    type="button"
                    disabled={!canAcceptOrDismiss}
                    onClick={() =>
                      onQuickUpdateStatus(rec.recommendation_id, "accepted")
                    }
                    className="min-h-11 flex-1 cursor-pointer rounded-[6px] border border-[#C8754D] bg-[#C8754D] px-3 py-2 text-xs font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B3623B] disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
                  >
                    Saya tertarik
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canAcceptOrDismiss}
                  onClick={() =>
                    onQuickUpdateStatus(rec.recommendation_id, "dismissed")
                  }
                  className={`${consoleSecondaryBtnClass} min-h-11 px-3 py-2 text-xs sm:min-h-0 ${
                    rec.status === "accepted" ? "w-full" : ""
                  }`}
                >
                  Abaikan
                </button>
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-[#18324B]/68">
              {isLocked ? (
                <>
                  Status{" "}
                  <strong>
                    {formatRecommendationStatusHuman(rec.status).toLowerCase()}
                  </strong>{" "}
                  sudah dikunci oleh sistem dan tidak dapat diubah lagi.
                </>
              ) : (
                <>
                  Menandai tertarik belum membuat booking. Untuk melanjutkan
                  transaksi, proses booking dilakukan melalui{" "}
                  <Link
                    href="/dashboard/bookings"
                    className="font-semibold text-[#18324B] underline hover:text-[#9A4B28]"
                  >
                    menu Booking
                  </Link>
                  .
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
