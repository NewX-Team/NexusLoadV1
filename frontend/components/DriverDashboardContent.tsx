"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Navigation,
  RefreshCw,
  Route,
  Truck,
} from "lucide-react";
import type { AuthMeData } from "@/lib/api/auth";
import { formatLicenseTypeLabel } from "@/lib/api/drivers";
import { fetchDriverTrips, type TripRecord } from "@/lib/api/trips";
import {
  formatDriverDateTime,
  formatDriverShortDate,
  formatTripShortCode,
} from "@/lib/driver/humanize";
import {
  DriverReportTypeBadge,
  DriverTripStatusBadge,
  DriverVehicleInspectionBadge,
} from "@/components/DriverStatusBadges";
import {
  ConsoleAlert,
  ConsolePageHeader,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface DriverDashboardContentProps {
  profile: AuthMeData;
}

export function DriverDashboardContent({
  profile,
}: DriverDashboardContentProps) {
  const router = useRouter();
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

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

  const activeTrips = useMemo(
    () => trips.filter((t) => t.status === "in_transit"),
    [trips]
  );
  const scheduledTrips = useMemo(
    () => trips.filter((t) => t.status === "scheduled"),
    [trips]
  );

  const recentReports = useMemo(() => {
    const combined = trips.flatMap((trip) =>
      (trip.reports ?? []).map((report) => ({
        ...report,
        tripRoute: `${trip.origin_location} → ${trip.destination_location}`,
        tripCode: formatTripShortCode(trip.id),
      }))
    );
    return combined
      .sort(
        (a, b) =>
          new Date(b.reported_at).getTime() - new Date(a.reported_at).getTime()
      )
      .slice(0, 5);
  }, [trips]);

  const driverProfile = profile.driver_profile;
  const driverName = driverProfile?.full_name || profile.user.username;

  function handleReload() {
    setErrorMessage(null);
    setIsLoading(true);
    setRefreshToken((prev) => prev + 1);
  }

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Beranda Pengemudi"
        title={`Halo, ${driverName}`}
        description={
          driverProfile
            ? `Ditugaskan oleh ${driverProfile.company_name}. Periksa perjalanan aktif, jadwal keberangkatan, dan kirim laporan perjalanan secara manual.`
            : "Periksa penugasan perjalanan dan kirim laporan perjalanan secara manual."
        }
        actions={
          <>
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
              <span>Segarkan Tugas</span>
            </button>
            <Link
              href="/dashboard/my-trips"
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              <Route className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              <span>Buka Perjalanan Saya</span>
            </Link>
          </>
        }
      />

      {errorMessage && (
        <ConsoleAlert tone="error" title="Gagal Memuat Tugas Perjalanan">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={handleReload}
              className={consoleSecondaryBtnClass}
            >
              Coba Lagi
            </button>
          </div>
        </ConsoleAlert>
      )}

      {isLoading ? (
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] px-5 py-10 text-sm text-[#18324B]/74">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          <span>Memuat daftar penugasan perjalanan...</span>
        </div>
      ) : trips.length === 0 ? (
        <section className={`${consolePanelClass} px-5 py-10 text-center`}>
          <p className="text-base font-bold text-[#18324B]">
            Belum ada perjalanan yang ditugaskan
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-[#18324B]/72">
            Penugasan perjalanan baru akan muncul di halaman ini setelah perusahaan pengelola menjadwalkan dan menerbitkan perjalanan atas nama Anda.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={handleReload}
              className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
            >
              Periksa Ulang Penugasan
            </button>
            <Link
              href="/dashboard/driver-profile"
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              Lihat Data SIM &amp; Akun
            </Link>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {/* A. Active In-Transit Trips Spotlight */}
          {activeTrips.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-[0.06em] text-[#9A4B28]">
                  Perjalanan Sedang Berjalan ({activeTrips.length})
                </h2>
              </div>

              <div className="space-y-4">
                {activeTrips.map((trip) => {
                  const sentReports = trip.reports ?? [];
                  const lastReport =
                    sentReports.length > 0
                      ? sentReports[sentReports.length - 1]
                      : null;

                  return (
                    <article
                      key={trip.id}
                      className="rounded-[6px] border-2 border-[#C8754D] bg-[#FBF9F4] p-4 sm:p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#18324B]/12 pb-3.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <DriverTripStatusBadge status={trip.status} />
                            <span className="font-mono text-xs font-semibold text-[#18324B]/65">
                              {formatTripShortCode(trip.id)}
                            </span>
                            {trip.company_name && (
                              <span className="text-xs font-medium text-[#18324B]/74">
                                · {trip.company_name}
                              </span>
                            )}
                          </div>
                          <h3 className="text-lg font-bold tracking-tight text-[#18324B] sm:text-xl">
                            {trip.origin_location} → {trip.destination_location}
                          </h3>
                        </div>

                        <Link
                          href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                            trip.id
                          )}`}
                          className={`${consoleSecondaryBtnClass} min-h-11 w-full sm:min-h-10 sm:w-auto`}
                        >
                          <span>Detail &amp; Laporan</span>
                          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </Link>
                      </div>

                      <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                          <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                            Kendaraan
                          </dt>
                          <dd className="mt-1 font-mono text-sm font-bold text-[#18324B]">
                            {trip.vehicle?.plate_number || "-"}
                          </dd>
                          <dd className="mt-0.5 text-[#18324B]/72">
                            {trip.vehicle?.vehicle_type || "-"}
                          </dd>
                          {trip.vehicle && (
                            <dd className="mt-1.5">
                              <DriverVehicleInspectionBadge
                                status={trip.vehicle.inspection_status}
                              />
                            </dd>
                          )}
                        </div>

                        <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                          <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                            Waktu Berangkat Aktual
                          </dt>
                          <dd className="mt-1 font-semibold text-[#18324B]">
                            {formatDriverDateTime(trip.actual_departure_at)}
                          </dd>
                          <dd className="mt-0.5 text-[#18324B]/68">
                            Perkiraan tiba:{" "}
                            {formatDriverDateTime(trip.planned_arrival_at)}
                          </dd>
                        </div>

                        <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3 sm:col-span-2">
                          <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                            Laporan Terkirim ({sentReports.length})
                          </dt>
                          {lastReport ? (
                            <dd className="mt-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <DriverReportTypeBadge
                                  type={lastReport.report_type}
                                />
                                <span className="font-semibold text-[#18324B]">
                                  {lastReport.reported_location}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#18324B]/68">
                                Dicatat {formatDriverDateTime(lastReport.reported_at)}
                              </p>
                            </dd>
                          ) : (
                            <dd className="mt-1 text-[#18324B]/72">
                              Belum ada laporan tambahan setelah keberangkatan.
                            </dd>
                          )}
                        </div>
                      </dl>

                      {/* Primary Next Field Actions */}
                      <div className="mt-4 flex flex-col gap-2 border-t border-[#18324B]/12 pt-4 sm:flex-row sm:flex-wrap">
                        <Link
                          href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                            trip.id
                          )}&action=checkpoint`}
                          className={`${consolePrimaryBtnClass} min-h-11 flex-1 sm:flex-initial`}
                        >
                          <Navigation className="h-4 w-4" strokeWidth={1.8} />
                          <span>Perbarui laporan perjalanan</span>
                        </Link>
                        <Link
                          href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                            trip.id
                          )}&action=incident`}
                          className={`${consoleDangerBtnClass} min-h-11 flex-1 sm:flex-initial`}
                        >
                          <AlertTriangle className="h-4 w-4" strokeWidth={1.8} />
                          <span>Laporkan kendala</span>
                        </Link>
                        <Link
                          href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                            trip.id
                          )}&action=arrival`}
                          className={`${consoleAccentBtnClass} min-h-11 flex-1 sm:flex-initial`}
                        >
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.8} />
                          <span>Laporkan kedatangan</span>
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* B. Scheduled Upcoming Trips */}
          <section className={`${consolePanelClass} overflow-hidden`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8]/60 px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2">
                <CalendarClock
                  className="h-4 w-4 text-[#C8754D]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <h2 className="text-sm font-bold text-[#18324B]">
                  Tugas Perjalanan Berikutnya ({scheduledTrips.length})
                </h2>
              </div>
              <Link
                href="/dashboard/my-trips"
                className="text-xs font-semibold text-[#18324B] hover:text-[#9A4B28] hover:underline"
              >
                Lihat semua perjalanan →
              </Link>
            </div>

            {scheduledTrips.length === 0 ? (
              <div className="px-5 py-7 text-sm text-[#18324B]/72">
                Tidak ada perjalanan berstatus Dijadwalkan saat ini.
              </div>
            ) : (
              <ul className="divide-y divide-[#18324B]/12">
                {scheduledTrips.map((trip) => (
                  <li
                    key={trip.id}
                    className="flex flex-col gap-3.5 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <DriverTripStatusBadge status={trip.status} />
                        <span className="font-mono text-xs text-[#18324B]/64">
                          {formatTripShortCode(trip.id)}
                        </span>
                        {trip.vehicle && (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#18324B]">
                            <Truck className="h-3.5 w-3.5 text-[#18324B]/65" />
                            {trip.vehicle.plate_number}
                          </span>
                        )}
                      </div>
                      <p className="text-base font-bold text-[#18324B]">
                        {trip.origin_location} → {trip.destination_location}
                      </p>
                      <p className="text-xs text-[#18324B]/74">
                        Rencana berangkat:{" "}
                        <span className="font-semibold text-[#18324B]">
                          {formatDriverDateTime(trip.planned_departure_at)}
                        </span>
                        {" · "}Perkiraan tiba:{" "}
                        {formatDriverDateTime(trip.planned_arrival_at)}
                      </p>
                      {trip.company_name && (
                        <p className="text-xs text-[#18324B]/65">
                          Penugasan: {trip.company_name}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                      <Link
                        href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                          trip.id
                        )}&action=departure`}
                        className={`${consolePrimaryBtnClass} min-h-11 w-full sm:min-h-10 sm:w-auto`}
                      >
                        Lapor keberangkatan
                      </Link>
                      <Link
                        href={`/dashboard/my-trips?tripId=${encodeURIComponent(
                          trip.id
                        )}`}
                        className={`${consoleSecondaryBtnClass} min-h-11 w-full sm:min-h-10 sm:w-auto`}
                      >
                        Detail
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* C. Recent Sent Reports Summary */}
          <section className={`${consolePanelClass} overflow-hidden`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8]/60 px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2">
                <ClipboardList
                  className="h-4 w-4 text-[#C8754D]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <h2 className="text-sm font-bold text-[#18324B]">
                  Riwayat Laporan Terbaru
                </h2>
              </div>
              <Link
                href="/dashboard/my-trips/history"
                className="text-xs font-semibold text-[#18324B] hover:text-[#9A4B28] hover:underline"
              >
                Buka halaman riwayat →
              </Link>
            </div>

            {recentReports.length === 0 ? (
              <div className="px-5 py-7 text-sm text-[#18324B]/72">
                Belum ada laporan perjalanan yang pernah dikirim.
              </div>
            ) : (
              <ul className="divide-y divide-[#18324B]/12">
                {recentReports.map((report) => (
                  <li key={report.id} className="space-y-1.5 px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <DriverReportTypeBadge type={report.report_type} />
                        <span className="text-sm font-semibold text-[#18324B]">
                          {report.reported_location}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#18324B]/65">
                        {formatDriverDateTime(report.reported_at)}
                      </span>
                    </div>
                    <p className="text-xs text-[#18324B]/72">
                      Rute: {report.tripRoute} ({report.tripCode})
                    </p>
                    {report.description && (
                      <p className="text-xs leading-relaxed text-[#18324B]/82">
                        {report.description}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Compact Driver Readiness Strip */}
      {driverProfile && (
        <section className={`${consolePanelClass} p-4 sm:p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/12 pb-3">
            <h2 className="text-sm font-bold text-[#18324B]">
              Identitas Pengemudi &amp; SIM Aktif
            </h2>
            <Link
              href="/dashboard/driver-profile"
              className="text-xs font-semibold text-[#18324B] hover:text-[#9A4B28] hover:underline"
            >
              Lihat detail akun →
            </Link>
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-[#18324B]/62">Perusahaan Pengelola</dt>
              <dd className="mt-0.5 font-semibold text-[#18324B]">
                {driverProfile.company_name}
              </dd>
            </div>
            <div>
              <dt className="text-[#18324B]/62">Nomor SIM &amp; Jenis</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                {driverProfile.license_number || "-"}
              </dd>
              <dd className="mt-0.5 text-[11px] text-[#18324B]/74">
                {formatLicenseTypeLabel(driverProfile.license_type)}
              </dd>
            </div>
            <div>
              <dt className="text-[#18324B]/62">Masa Berlaku SIM</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                {formatDriverShortDate(driverProfile.license_expires_at)}
              </dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
