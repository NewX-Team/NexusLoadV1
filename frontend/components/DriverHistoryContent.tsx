"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ClipboardList, RefreshCw, Route } from "lucide-react";
import {
  fetchDriverTrips,
  type TripRecord,
  type TripReportType,
} from "@/lib/api/trips";
import {
  formatDriverDateTime,
  formatTripShortCode,
} from "@/lib/driver/humanize";
import { DriverWorkspaceShell } from "@/components/DriverWorkspaceShell";
import {
  DriverReportTypeBadge,
  DriverTripStatusBadge,
} from "@/components/DriverStatusBadges";
import { DriverAuthorizedPhotoModal } from "@/components/DriverAuthorizedPhotoModal";
import {
  ConsoleAlert,
  ConsolePageHeader,
  consolePanelClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

function DriverHistoryInner() {
  const router = useRouter();
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reportFilter, setReportFilter] = useState<"all" | TripReportType>(
    "all"
  );
  const [refreshToken, setRefreshToken] = useState(0);

  const [photoModalState, setPhotoModalState] = useState<{
    url: string;
    title: string;
    subtitle: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchDriverTrips(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setErrorMessage(res.message);
        setIsLoading(false);
        return;
      }
      setTrips(res.data.trips);
      setIsLoading(false);
    });
    return () => controller.abort();
  }, [refreshToken, router]);

  const allReports = useMemo(() => {
    const flattened = trips.flatMap((trip) =>
      (trip.reports ?? []).map((report) => ({
        ...report,
        tripOrigin: trip.origin_location,
        tripDestination: trip.destination_location,
        tripCode: formatTripShortCode(trip.id),
        plateNumber: trip.vehicle?.plate_number || "-",
      }))
    );

    return flattened.sort(
      (a, b) =>
        new Date(b.reported_at).getTime() - new Date(a.reported_at).getTime()
    );
  }, [trips]);

  const filteredReports = useMemo(() => {
    if (reportFilter === "all") return allReports;
    return allReports.filter((r) => r.report_type === reportFilter);
  }, [allReports, reportFilter]);

  const finishedTrips = useMemo(
    () =>
      trips.filter(
        (t) => t.status === "completed" || t.status === "cancelled"
      ),
    [trips]
  );

  function handleReload() {
    setErrorMessage(null);
    setIsLoading(true);
    setRefreshToken((prev) => prev + 1);
  }

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Catatan Lapangan Kronologis"
        title="Riwayat &amp; Laporan Perjalanan"
        description="Seluruh laporan keberangkatan, perkembangan perjalanan, kendala, dan kedatangan yang pernah Anda kirim beserta arsip perjalanan selesai."
        actions={
          <button
            type="button"
            onClick={handleReload}
            disabled={isLoading}
            className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>
        }
      />

      {errorMessage && (
        <ConsoleAlert tone="error" title="Gagal Memuat Riwayat Laporan">
          {errorMessage}
        </ConsoleAlert>
      )}

      {isLoading ? (
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] px-5 py-10 text-sm text-[#18324B]/74">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat riwayat laporan perjalanan...</span>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Report Type Filter Tabs */}
          <div
            role="group"
            aria-label="Filter jenis laporan"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { value: "all", label: `Semua Laporan (${allReports.length})` },
                {
                  value: "departure",
                  label: `Keberangkatan (${
                    allReports.filter((r) => r.report_type === "departure")
                      .length
                  })`,
                },
                {
                  value: "checkpoint",
                  label: `Perkembangan Perjalanan (${
                    allReports.filter((r) => r.report_type === "checkpoint")
                      .length
                  })`,
                },
                {
                  value: "incident",
                  label: `Kendala Perjalanan (${
                    allReports.filter((r) => r.report_type === "incident")
                      .length
                  })`,
                },
                {
                  value: "arrival",
                  label: `Kedatangan (${
                    allReports.filter((r) => r.report_type === "arrival").length
                  })`,
                },
              ] as const
            ).map((tab) => {
              const active = reportFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setReportFilter(tab.value)}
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

          {/* Chronological Report Log */}
          <section className={`${consolePanelClass} overflow-hidden`}>
            <div className="flex items-center gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8]/60 px-4 py-3.5 sm:px-5">
              <ClipboardList
                className="h-4 w-4 text-[#C8754D]"
                strokeWidth={1.8}
              />
              <h2 className="text-sm font-bold text-[#18324B]">
                Daftar Laporan Terkirim ({filteredReports.length})
              </h2>
            </div>

            {filteredReports.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-semibold text-[#18324B]">
                  {allReports.length === 0
                    ? "Belum ada laporan perjalanan."
                    : "Tidak ada laporan yang cocok dengan filter jenis laporan ini."}
                </p>
                <p className="mt-1 text-xs text-[#18324B]/68">
                  Laporan keberangkatan, perkembangan perjalanan, kendala, dan kedatangan yang Anda kirim akan tercatat di sini secara berurutan.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#18324B]/12">
                {filteredReports.map((report) => (
                  <li key={report.id} className="space-y-2 p-4 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <DriverReportTypeBadge type={report.report_type} />
                        <span className="text-sm font-bold text-[#18324B]">
                          {report.reported_location}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#18324B]/65">
                        {formatDriverDateTime(report.reported_at)}
                      </span>
                    </div>

                    <p className="text-xs text-[#18324B]/74">
                      Perjalanan:{" "}
                      <span className="font-semibold text-[#18324B]">
                        {report.tripOrigin} → {report.tripDestination}
                      </span>{" "}
                      ({report.tripCode} · {report.plateNumber})
                    </p>

                    {report.description && (
                      <p className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8]/75 px-3 py-2 text-xs leading-relaxed text-[#18324B]/86">
                        {report.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {report.has_photo && report.photo_download_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setPhotoModalState({
                              url: report.photo_download_url!,
                              title: `Foto Bukti · ${report.reported_location}`,
                              subtitle: `${report.tripOrigin} → ${
                                report.tripDestination
                              } · ${formatDriverDateTime(report.reported_at)}`,
                            })
                          }
                          className={`${consoleSecondaryBtnClass} min-h-11 px-3 py-1.5 text-xs sm:min-h-9`}
                        >
                          <Camera className="h-3.5 w-3.5" strokeWidth={1.8} />
                          <span>Lihat Foto Bukti</span>
                        </button>
                      )}

                      <Link
                        href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                          report.trip_id
                        )}`}
                        className="inline-flex min-h-11 items-center text-xs font-semibold text-[#18324B] hover:text-[#9A4B28] hover:underline sm:min-h-9"
                      >
                        Lihat detail perjalanan →
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Completed & Cancelled Trips Archive */}
          <section className={`${consolePanelClass} overflow-hidden`}>
            <div className="flex items-center gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8]/60 px-4 py-3.5 sm:px-5">
              <Route className="h-4 w-4 text-[#C8754D]" strokeWidth={1.8} />
              <h2 className="text-sm font-bold text-[#18324B]">
                Perjalanan Selesai &amp; Dibatalkan ({finishedTrips.length})
              </h2>
            </div>

            {finishedTrips.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#18324B]/70">
                Belum ada perjalanan berstatus Selesai atau Dibatalkan.
              </div>
            ) : (
              <ul className="divide-y divide-[#18324B]/12">
                {finishedTrips.map((trip) => (
                  <li
                    key={trip.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <DriverTripStatusBadge status={trip.status} />
                        <span className="font-mono text-xs text-[#18324B]/64">
                          {formatTripShortCode(trip.id)}
                        </span>
                        <span className="font-mono text-xs font-semibold text-[#18324B]">
                          {trip.vehicle?.plate_number || "-"}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[#18324B]">
                        {trip.origin_location} → {trip.destination_location}
                      </p>
                      <p className="text-xs text-[#18324B]/70">
                        {trip.actual_arrival_at
                          ? `Tiba aktual: ${formatDriverDateTime(
                              trip.actual_arrival_at
                            )}`
                          : `Rencana berangkat: ${formatDriverDateTime(
                              trip.planned_departure_at
                            )}`}{" "}
                        · {(trip.reports ?? []).length} laporan
                      </p>
                    </div>

                    <Link
                      href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                        trip.id
                      )}`}
                      className={`${consoleSecondaryBtnClass} min-h-11 w-full sm:min-h-9 sm:w-auto`}
                    >
                      Lihat Rincian
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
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

export function DriverHistoryContent() {
  return (
    <DriverWorkspaceShell>
      <DriverHistoryInner />
    </DriverWorkspaceShell>
  );
}
