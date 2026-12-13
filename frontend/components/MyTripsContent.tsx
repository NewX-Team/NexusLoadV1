"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  ClipboardList,
  MapPin,
  RefreshCw,
  Truck,
} from "lucide-react";
import {
  fetchDriverTripDetail,
  fetchDriverTrips,
  type TripRecord,
  type TripReportRecord,
  type TripReportType,
  type TripStatus,
} from "@/lib/api/trips";
import {
  formatDriverDateTime,
  formatDriverTripStatusHuman,
  formatDriverVehicleInspectionHuman,
  formatDriverVehicleOperationalHuman,
  formatTripShortCode,
} from "@/lib/driver/humanize";
import { DriverWorkspaceShell } from "@/components/DriverWorkspaceShell";
import {
  DriverReportTypeBadge,
  DriverTripStatusBadge,
  DriverVehicleInspectionBadge,
} from "@/components/DriverStatusBadges";
import { DriverTripReportForm } from "@/components/DriverTripReportForm";
import { DriverAuthorizedPhotoModal } from "@/components/DriverAuthorizedPhotoModal";
import {
  ConsoleAlert,
  ConsolePageHeader,
  consolePanelClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const VALID_ACTIONS = new Set<TripReportType>([
  "departure",
  "checkpoint",
  "incident",
  "arrival",
]);

function MyTripsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTripId = searchParams.get("tripId")?.trim() || "";
  const paramActionRaw = searchParams.get("action")?.trim() || "";
  const paramAction = VALID_ACTIONS.has(paramActionRaw as TripReportType)
    ? (paramActionRaw as TripReportType)
    : null;

  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [isLoadingTrips, setIsLoadingTrips] = useState(true);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | TripStatus>("all");

  const [selectedTripId, setSelectedTripId] = useState<string>(paramTripId);
  const [detailData, setDetailData] = useState<{
    trip: TripRecord;
    reports: TripReportRecord[];
  } | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [photoModalState, setPhotoModalState] = useState<{
    url: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadTrips = useCallback(
    async (signal?: AbortSignal) => {
      setTripsError(null);
      const res = await fetchDriverTrips(signal);
      if (signal?.aborted) return null;

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return null;
        }
        setTripsError(res.message);
        setIsLoadingTrips(false);
        return null;
      }

      setTrips(res.data.trips);
      setIsLoadingTrips(false);
      return res.data.trips;
    },
    [router]
  );

  // Initial load of assigned trips
  useEffect(() => {
    const controller = new AbortController();
    fetchDriverTrips(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setTripsError(res.message);
        setIsLoadingTrips(false);
        return;
      }

      const fetched = res.data.trips;
      setTrips(fetched);
      setIsLoadingTrips(false);

      if (fetched.length > 0) {
        setSelectedTripId((prev) => {
          if (paramTripId && fetched.some((t) => t.id === paramTripId)) {
            return paramTripId;
          }
          if (prev && fetched.some((t) => t.id === prev)) {
            return prev;
          }
          return (
            fetched.find((t) => t.status === "in_transit")?.id ??
            fetched.find((t) => t.status === "scheduled")?.id ??
            fetched[0].id
          );
        });
      }
    });
    return () => controller.abort();
  }, [paramTripId, refreshToken, router]);

  // Load selected trip detail
  useEffect(() => {
    if (!selectedTripId) return;
    const controller = new AbortController();
    fetchDriverTripDetail(selectedTripId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setDetailError(res.message);
        setDetailData(null);
        setIsLoadingDetail(false);
        return;
      }
      setDetailData(res.data);
      setDetailError(null);
      setIsLoadingDetail(false);
    });
    return () => controller.abort();
  }, [selectedTripId, refreshToken, router]);

  function handleSelectTrip(tripId: string) {
    setSelectedTripId(tripId);
    setDetailError(null);
    setIsLoadingDetail(true);
    if (window.innerWidth < 1024) {
      setTimeout(() => {
        document
          .getElementById("driver-trip-detail-panel")
          ?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
      }, 80);
    }
  }

  async function handleRefresh() {
    setIsLoadingTrips(true);
    if (selectedTripId) {
      setIsLoadingDetail(true);
    }
    setRefreshToken((prev) => prev + 1);
  }

  async function handleReportSubmitted(updated: {
    trip: TripRecord;
    reports: TripReportRecord[];
    message: string;
  }) {
    setDetailData({
      trip: updated.trip,
      reports: updated.reports,
    });
    await loadTrips();
  }

  const groupedTrips = useMemo(() => {
    const filterMatches = (t: TripRecord) =>
      statusFilter === "all" || t.status === statusFilter;

    return {
      in_transit: trips.filter(
        (t) => t.status === "in_transit" && filterMatches(t)
      ),
      scheduled: trips.filter(
        (t) => t.status === "scheduled" && filterMatches(t)
      ),
      completed: trips.filter(
        (t) => t.status === "completed" && filterMatches(t)
      ),
      cancelled: trips.filter(
        (t) => t.status === "cancelled" && filterMatches(t)
      ),
    };
  }, [trips, statusFilter]);

  const counts = useMemo(
    () => ({
      all: trips.length,
      in_transit: trips.filter((t) => t.status === "in_transit").length,
      scheduled: trips.filter((t) => t.status === "scheduled").length,
      completed: trips.filter((t) => t.status === "completed").length,
      cancelled: trips.filter((t) => t.status === "cancelled").length,
    }),
    [trips]
  );

  const visibleGroups: Array<{
    key: TripStatus;
    title: string;
    items: TripRecord[];
  }> = (
    [
      {
        key: "in_transit",
        title: "Sedang Berjalan",
        items: groupedTrips.in_transit,
      },
      {
        key: "scheduled",
        title: "Dijadwalkan",
        items: groupedTrips.scheduled,
      },
      {
        key: "completed",
        title: "Selesai",
        items: groupedTrips.completed,
      },
      {
        key: "cancelled",
        title: "Dibatalkan",
        items: groupedTrips.cancelled,
      },
    ] as Array<{ key: TripStatus; title: string; items: TripRecord[] }>
  ).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Operasional Tugas Pengemudi"
        title="Perjalanan Saya"
        description="Daftar perjalanan yang ditugaskan perusahaan kepada Anda. Pilih perjalanan untuk melihat rincian armada dan mengirim laporan lapangan."
        actions={
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isLoadingTrips}
            className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingTrips ? "animate-spin" : ""}`}
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>
        }
      />

      {tripsError && (
        <ConsoleAlert tone="error" title="Gagal Memuat Daftar Perjalanan">
          {tripsError}
        </ConsoleAlert>
      )}

      {isLoadingTrips ? (
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] px-5 py-10 text-sm text-[#18324B]/74">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat perjalanan yang ditugaskan...</span>
        </div>
      ) : trips.length === 0 ? (
        <section className={`${consolePanelClass} px-5 py-10 text-center`}>
          <p className="text-base font-bold text-[#18324B]">
            Belum ada perjalanan yang ditugaskan kepada Anda.
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-[#18324B]/72">
            Perusahaan pengelola belum menugaskan perjalanan aktif atau terjadwal pada akun Anda.
          </p>
        </section>
      ) : (
        <>
          {/* Filter Status Bar */}
          <div
            role="group"
            aria-label="Filter status perjalanan"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { value: "all", label: `Semua (${counts.all})` },
                {
                  value: "in_transit",
                  label: `Sedang Berjalan (${counts.in_transit})`,
                },
                {
                  value: "scheduled",
                  label: `Dijadwalkan (${counts.scheduled})`,
                },
                { value: "completed", label: `Selesai (${counts.completed})` },
                {
                  value: "cancelled",
                  label: `Dibatalkan (${counts.cancelled})`,
                },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setStatusFilter(tab.value)}
                  className={`min-h-11 cursor-pointer rounded-[6px] border px-3.5 py-2 text-xs font-semibold transition-colors sm:min-h-9 ${
                    active
                      ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                      : "border-[#18324B]/22 bg-[#FBF9F4] text-[#18324B] hover:bg-[#ECE7DA]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            {/* Categorized Trip List */}
            <aside className="space-y-5 lg:col-span-5">
              {visibleGroups.length === 0 ? (
                <div className={`${consolePanelClass} p-6 text-center text-sm text-[#18324B]/72`}>
                  Tidak ada perjalanan dengan status yang dipilih.
                </div>
              ) : (
                visibleGroups.map((group) => (
                  <section key={group.key} className="space-y-2.5">
                    <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-[#18324B]/72">
                      {group.title} ({group.items.length})
                    </h2>

                    <div className="space-y-2.5">
                      {group.items.map((trip) => {
                        const isSelected = trip.id === selectedTripId;
                        return (
                          <button
                            key={trip.id}
                            type="button"
                            onClick={() => handleSelectTrip(trip.id)}
                            className={`w-full cursor-pointer rounded-[6px] border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] ${
                              isSelected
                                ? "border-2 border-[#C8754D] bg-[#FBF9F4]"
                                : "border-[#18324B]/18 bg-[#FBF9F4] hover:border-[#18324B]/40 hover:bg-[#ECE7DA]/45"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <DriverTripStatusBadge status={trip.status} />
                              <span className="font-mono text-[11px] font-semibold text-[#18324B]/65">
                                {formatTripShortCode(trip.id)}
                              </span>
                            </div>

                            <p className="mt-2 text-sm font-bold leading-snug text-[#18324B]">
                              {trip.origin_location} → {trip.destination_location}
                            </p>

                            <div className="mt-2 space-y-1 text-xs text-[#18324B]/72">
                              <p>
                                Kendaraan:{" "}
                                <span className="font-mono font-semibold text-[#18324B]">
                                  {trip.vehicle?.plate_number || "-"}
                                </span>{" "}
                                {trip.vehicle?.vehicle_type
                                  ? `(${trip.vehicle.vehicle_type})`
                                  : ""}
                              </p>
                              <p>
                                Berangkat:{" "}
                                <span className="font-medium text-[#18324B]">
                                  {formatDriverDateTime(
                                    trip.planned_departure_at
                                  )}
                                </span>
                              </p>
                              <p>
                                Estimasi tiba:{" "}
                                {formatDriverDateTime(trip.planned_arrival_at)}
                              </p>
                            </div>

                            <div className="mt-3 flex items-center justify-between border-t border-[#18324B]/10 pt-2.5 text-xs">
                              <span className="text-[#18324B]/65">
                                {(trip.reports ?? []).length} laporan tercatat
                              </span>
                              <span
                                className={`font-semibold ${
                                  isSelected
                                    ? "text-[#9A4B28]"
                                    : "text-[#18324B]"
                                }`}
                              >
                                {isSelected
                                  ? "Sedang dibuka"
                                  : "Buka detail →"}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </aside>

            {/* Selected Trip Detail + Report Form + Report History */}
            <section
              id="driver-trip-detail-panel"
              className="lg:col-span-7"
            >
              {isLoadingDetail ? (
                <div className={`${consolePanelClass} flex items-center gap-3 p-6 text-sm text-[#18324B]/74`}>
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
                  <span>Memuat detail perjalanan...</span>
                </div>
              ) : detailError ? (
                <ConsoleAlert tone="error" title="Gagal Memuat Detail Perjalanan">
                  {detailError}
                </ConsoleAlert>
              ) : detailData ? (
                <div className={`${consolePanelClass} space-y-6 p-4 sm:p-6`}>
                  {/* A. Primary Information */}
                  <div className="space-y-3 border-b border-[#18324B]/14 pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <DriverTripStatusBadge status={detailData.trip.status} />
                        <span className="font-mono text-xs font-semibold text-[#18324B]/68">
                          {formatTripShortCode(detailData.trip.id)}
                        </span>
                      </div>
                      {detailData.trip.company_name && (
                        <span className="text-xs font-semibold text-[#18324B]/78">
                          Penugasan: {detailData.trip.company_name}
                        </span>
                      )}
                    </div>

                    <h2 className="text-xl font-bold tracking-tight text-[#18324B]">
                      {detailData.trip.origin_location} →{" "}
                      {detailData.trip.destination_location}
                    </h2>

                    <p className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] px-3 py-2 text-xs leading-relaxed text-[#18324B]/80">
                      {
                        formatDriverTripStatusHuman(detailData.trip.status)
                          .helper
                      }
                    </p>
                  </div>

                  {/* B. Actual Schedule, Vehicle & Address Info */}
                  <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                    <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3.5">
                      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                        <Truck className="h-3.5 w-3.5 text-[#C8754D]" />
                        <span>Kendaraan Penugasan</span>
                      </dt>
                      <dd className="mt-1.5 font-mono text-sm font-bold text-[#18324B]">
                        {detailData.trip.vehicle?.plate_number || "-"}
                      </dd>
                      <dd className="mt-0.5 text-[#18324B]/75">
                        {detailData.trip.vehicle?.vehicle_type || "-"} · Status:{" "}
                        {formatDriverVehicleOperationalHuman(
                          detailData.trip.vehicle?.status
                        )}
                      </dd>
                      {detailData.trip.vehicle && (
                        <dd className="mt-2 space-y-1">
                          <DriverVehicleInspectionBadge
                            status={detailData.trip.vehicle.inspection_status}
                          />
                          <p className="text-[11px] leading-snug text-[#18324B]/68">
                            {
                              formatDriverVehicleInspectionHuman(
                                detailData.trip.vehicle.inspection_status
                              ).helper
                            }
                          </p>
                        </dd>
                      )}
                    </div>

                    <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3.5">
                      <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                        Jadwal &amp; Waktu Aktual
                      </dt>
                      <dd className="mt-1.5 space-y-1 text-[#18324B]/82">
                        <p>
                          <span className="font-semibold text-[#18324B]">
                            Rencana berangkat:{" "}
                          </span>
                          {formatDriverDateTime(
                            detailData.trip.planned_departure_at
                          )}
                        </p>
                        <p>
                          <span className="font-semibold text-[#18324B]">
                            Perkiraan tiba:{" "}
                          </span>
                          {formatDriverDateTime(
                            detailData.trip.planned_arrival_at
                          )}
                        </p>
                        <p>
                          <span className="font-semibold text-[#18324B]">
                            Berangkat aktual:{" "}
                          </span>
                          {detailData.trip.actual_departure_at
                            ? formatDriverDateTime(
                                detailData.trip.actual_departure_at
                              )
                            : "Belum tercatat"}
                        </p>
                        {detailData.trip.actual_arrival_at && (
                          <p>
                            <span className="font-semibold text-[#18324B]">
                              Tiba aktual:{" "}
                            </span>
                            {formatDriverDateTime(
                              detailData.trip.actual_arrival_at
                            )}
                          </p>
                        )}
                      </dd>
                    </div>

                    <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3.5">
                      <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                        Kapasitas Angkut Ditawarkan
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-bold text-[#18324B]">
                        {detailData.trip.offered_weight_kg.toLocaleString(
                          "id-ID"
                        )}{" "}
                        kg · {detailData.trip.offered_volume_m3} m³
                      </dd>
                    </div>

                    <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3.5">
                      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                        <MapPin className="h-3.5 w-3.5 text-[#C8754D]" />
                        <span>Titik Alamat Muat &amp; Bongkar</span>
                      </dt>
                      <dd className="mt-1 space-y-1 text-[#18324B]/82">
                        <p>
                          <span className="font-semibold text-[#18324B]">
                            Asal:{" "}
                          </span>
                          {detailData.trip.origin_address ||
                            detailData.trip.origin_location}
                        </p>
                        <p>
                          <span className="font-semibold text-[#18324B]">
                            Tujuan:{" "}
                          </span>
                          {detailData.trip.destination_address ||
                            detailData.trip.destination_location}
                        </p>
                      </dd>
                    </div>
                  </dl>

                  {/* C. Contextual Trip Reporting Form */}
                  {detailData.trip.status === "scheduled" ||
                  detailData.trip.status === "in_transit" ? (
                    <DriverTripReportForm
                      key={`${detailData.trip.id}-${detailData.trip.status}-${
                        paramAction ?? ""
                      }`}
                      trip={detailData.trip}
                      preferredAction={paramAction}
                      onReportSubmitted={(res) => void handleReportSubmitted(res)}
                    />
                  ) : (
                    <div className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/65 px-4 py-3 text-xs text-[#18324B]/80">
                      {detailData.trip.status === "completed"
                        ? "Perjalanan ini sudah berstatus Selesai. Formulir laporan baru ditutup dan riwayat tetap dapat diperiksa di bawah."
                        : "Perjalanan ini dibatalkan oleh perusahaan dan tidak dapat menerima laporan."}
                    </div>
                  )}

                  {/* D. Reports History for This Trip */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ClipboardList
                          className="h-4 w-4 text-[#C8754D]"
                          strokeWidth={1.8}
                        />
                        <h3 className="text-sm font-bold text-[#18324B]">
                          Riwayat Laporan Perjalanan ({detailData.reports.length})
                        </h3>
                      </div>
                    </div>

                    {detailData.reports.length === 0 ? (
                      <div className="rounded-[6px] border border-dashed border-[#18324B]/24 bg-[#F4F1E8]/55 px-4 py-7 text-center text-xs text-[#18324B]/70">
                        Belum ada laporan perjalanan yang dikirim untuk tugas ini.
                      </div>
                    ) : (
                      <ul className="space-y-2.5">
                        {detailData.reports.map((report) => (
                          <li
                            key={report.id}
                            className="rounded-[6px] border border-[#18324B]/15 bg-[#F4F1E8]/55 p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <DriverReportTypeBadge
                                  type={report.report_type}
                                />
                                <span className="font-semibold text-[#18324B]">
                                  {report.reported_location}
                                </span>
                              </div>
                              <span className="font-mono text-[11px] text-[#18324B]/64">
                                {formatDriverDateTime(report.reported_at)}
                              </span>
                            </div>

                            {report.description && (
                              <p className="mt-2 leading-relaxed text-[#18324B]/84">
                                {report.description}
                              </p>
                            )}

                            {report.has_photo && report.photo_download_url && (
                              <div className="mt-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPhotoModalState({
                                      url: report.photo_download_url!,
                                      title: `Foto Bukti · ${report.reported_location}`,
                                      subtitle: `${formatDriverDateTime(
                                        report.reported_at
                                      )}`,
                                    })
                                  }
                                  className={`${consoleSecondaryBtnClass} min-h-11 px-3 py-1.5 text-xs sm:min-h-9`}
                                >
                                  <Camera
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.8}
                                  />
                                  <span>Lihat Foto Bukti</span>
                                </button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              ) : null}
            </section>
          </div>
        </>
      )}

      {photoModalState && (
        <DriverAuthorizedPhotoModal
          photoUrl={photoModalState.url}
          title={photoModalState.title}
          subtitle={photoModalState.subtitle}
          onClose={() => setPhotoModalState(null)}
        />
      )}
    </div>
  );
}

export function MyTripsContent() {
  return (
    <DriverWorkspaceShell>
      <MyTripsInner />
    </DriverWorkspaceShell>
  );
}
