"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import { fetchDrivers, type DriverRecord } from "@/lib/api/drivers";
import { fetchVehicles, type VehicleRecord } from "@/lib/api/vehicles";
import {
  fetchCompanyTrips,
  formatTripDateTime,
  type TripRecord,
  type TripsListData,
} from "@/lib/api/trips";
import { TripStatusBadge } from "@/components/TripStatusBadge";
import { TripFormModal } from "@/components/TripFormModal";
import { TripDetailModal } from "@/components/TripDetailModal";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";

type TripsGateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      data: TripsListData;
      vehicles: VehicleRecord[];
      drivers: DriverRecord[];
    };

export function TripsContent() {
  const router = useRouter();
  const [gateState, setGateState] = useState<TripsGateState>({
    status: "loading",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [page, setPage] = useState(1);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [formModalState, setFormModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    trip: TripRecord | null;
  }>({ open: false, mode: "create", trip: null });

  const [detailTrip, setDetailTrip] = useState<TripRecord | null>(null);

  const loadTripsWorkspace = useCallback(
    async (
      search: string,
      status: string,
      targetPage: number,
      signal?: AbortSignal
    ) => {
      const [tripsRes, vehiclesRes, driversRes] = await Promise.all([
        fetchCompanyTrips(
          { search, status, page: targetPage, limit: 12 },
          signal
        ),
        fetchVehicles({}, signal),
        fetchDrivers({}, signal),
      ]);

      if (signal?.aborted) return;

      if (!tripsRes.ok) {
        if (tripsRes.status === 401) {
          router.replace("/login");
          return;
        }
        if (tripsRes.code === "COMPANY_PROFILE_REQUIRED") {
          setGateState({ status: "needs_onboarding" });
          return;
        }
        setGateState({
          status: "error",
          message: tripsRes.message,
        });
        return;
      }

      const vehicles = vehiclesRes.ok ? vehiclesRes.data.vehicles : [];
      // Pending companies cannot access /api/drivers (403); fallback gracefully so drafts still work
      const drivers = driversRes.ok ? driversRes.data.drivers : [];

      setGateState({
        status: "ready",
        data: tripsRes.data,
        vehicles,
        drivers,
      });
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((meRes) => {
      if (!active || controller.signal.aborted) return;

      if (!meRes.ok) {
        if (meRes.status === 401 || meRes.status === 403) {
          router.replace("/login");
          return;
        }
        setGateState({ status: "error", message: meRes.message });
        return;
      }

      if (meRes.data.user.account_type !== "company") {
        setGateState({
          status: "forbidden",
          message:
            "Halaman Trip Management hanya tersedia untuk akun Company.",
        });
        return;
      }

      if (
        meRes.data.profile_status === "company_profile_incomplete" ||
        !meRes.data.company_membership
      ) {
        setGateState({ status: "needs_onboarding" });
        return;
      }

      loadTripsWorkspace("", "", 1, controller.signal);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [router, loadTripsWorkspace]);

  async function refreshTrips(
    nextSearch = searchQuery,
    nextStatus = statusFilter,
    nextPage = page
  ) {
    setIsRefreshing(true);
    await loadTripsWorkspace(nextSearch, nextStatus, nextPage);
    setIsRefreshing(false);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    await logoutUser();
    router.replace("/login");
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    refreshTrips(searchQuery, statusFilter, 1);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    setPage(1);
    refreshTrips(searchQuery, nextStatus, 1);
  }

  function handleResetFilters() {
    setSearchQuery("");
    setStatusFilter("");
    setPage(1);
    refreshTrips("", "", 1);
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    refreshTrips(searchQuery, statusFilter, nextPage);
  }

  if (gateState.status === "loading") {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="h-6 w-48 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="mt-4 h-4 w-72 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
          <div className="mt-6 grid gap-4 sm:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800/60"
              />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 shadow-sm dark:border-amber-900/60 dark:bg-zinc-900">
          <h1 className="text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            Profil Perusahaan Belum Lengkap
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Lengkapi profil perusahaan Anda terlebih dahulu sebelum membuat
            dan mengelola perjalanan armada.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/onboarding/company"
              className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Lengkapi Profil Perusahaan
            </Link>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-red-200 bg-white p-8 shadow-sm dark:border-red-900/60 dark:bg-zinc-900">
          <h1 className="text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            {gateState.status === "forbidden"
              ? "Akses Ditolak"
              : "Gagal Memuat Data Perjalanan"}
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {gateState.message}
          </p>
          <div className="mt-6">
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { data, vehicles, drivers } = gateState;
  const isCompanyVerified = data.company.verification_status === "verified";

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Link
              href="/dashboard"
              className="hover:text-blue-600 dark:hover:text-blue-400"
            >
              Dashboard
            </Link>
            <span>/</span>
            <span className="text-zinc-900 dark:text-zinc-100">
              Trip Management
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Manajemen Perjalanan — {data.company.name}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Rencanakan jadwal rute, cek bentrokan jadwal kendaraan dan driver,
            publikasikan trip, serta pantau laporan lapangan dari pengemudi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", trip: null })
            }
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            + Buat Perjalanan (Draft)
          </button>
          <Link
            href="/dashboard"
            className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            Dashboard
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {isLoggingOut ? "Keluar..." : "Keluar"}
          </button>
        </div>
      </header>

      {/* Pending Notice */}
      {!isCompanyVerified && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
          Status verifikasi perusahaan saat ini:{" "}
          <strong className="font-semibold">
            {data.company.verification_status}
          </strong>
          . Anda dapat menyusun perjalanan berstatus <strong>Draft</strong>{" "}
          terlebih dahulu, namun publikasi perjalanan ke status{" "}
          <strong>Terjadwal</strong> dan pengelolaan daftar pengemudi baru aktif
          setelah akun perusahaan diverifikasi oleh Super Admin.
        </div>
      )}

      {/* Summary Cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Total Perjalanan
          </p>
          <p className="mt-1.5 text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            {data.summary.total}
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Draft
          </p>
          <p className="mt-1.5 text-2xl font-bold text-zinc-700 dark:text-zinc-200">
            {data.summary.draft}
          </p>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-sm dark:border-blue-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            Terjadwal
          </p>
          <p className="mt-1.5 text-2xl font-bold text-blue-700 dark:text-blue-300">
            {data.summary.scheduled}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm dark:border-amber-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
            Dalam Perjalanan
          </p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-300">
            {data.summary.in_transit}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-900/50 dark:bg-zinc-900 sm:col-span-1">
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Selesai
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300">
            {data.summary.completed}
          </p>
        </div>
      </section>

      {/* Filters & Capacity Note */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari rute asal atau tujuan (mis. Jakarta, Surabaya)..."
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={isRefreshing}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Cari Rute
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => handleStatusFilterChange(e.target.value)}
              aria-label="Filter status perjalanan"
              className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="draft">Draft</option>
              <option value="scheduled">Terjadwal</option>
              <option value="in_transit">Dalam Perjalanan</option>
              <option value="completed">Selesai</option>
              <option value="cancelled">Dibatalkan</option>
            </select>

            {(searchQuery || statusFilter) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-xl border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
          Catatan aturan kapasitas & jadwal: kapasitas yang ditawarkan pada
          setiap trip tidak dapat melebihi kapasitas maksimum kendaraan pada
          Fleet Management, dan setiap jadwal aktif diperiksa terhadap bentrokan
          waktu kendaraan maupun pengemudi. Status{" "}
          <span className="font-medium">inspection_status</span> kendaraan
          ditampilkan terpisah sebagai indikator kesiapan inspeksi.
        </p>
      </section>

      {/* Trips List */}
      <section className="space-y-3">
        {data.trips.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
            <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {searchQuery || statusFilter
                ? "Tidak ada perjalanan yang cocok dengan filter Anda."
                : "Belum ada perjalanan yang dibuat."}
            </p>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Buat perjalanan baru dalam status Draft dengan memilih armada dari
              Fleet Management.
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={() =>
                  setFormModalState({ open: true, mode: "create", trip: null })
                }
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Buat Perjalanan Pertama
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            {data.trips.map((trip) => (
              <article
                key={trip.id}
                className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <TripStatusBadge status={trip.status} />
                      {trip.vehicle && (
                        <InspectionStatusBadge
                          status={trip.vehicle.inspection_status}
                        />
                      )}
                      {typeof trip.reports_count === "number" &&
                        trip.reports_count > 0 && (
                          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            {trip.reports_count} Laporan Driver
                          </span>
                        )}
                    </div>

                    <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                      {trip.origin_location} → {trip.destination_location}
                    </h2>

                    <div className="grid gap-2 text-xs text-zinc-600 dark:text-zinc-400 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <span className="font-medium text-zinc-500 dark:text-zinc-500">
                          Armada:
                        </span>{" "}
                        {trip.vehicle ? (
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {trip.vehicle.plate_number} (
                            {trip.vehicle.vehicle_type})
                          </span>
                        ) : (
                          "-"
                        )}
                      </div>
                      <div>
                        <span className="font-medium text-zinc-500 dark:text-zinc-500">
                          Pengemudi:
                        </span>{" "}
                        {trip.driver ? (
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {trip.driver.full_name}
                          </span>
                        ) : (
                          <span className="italic text-amber-600 dark:text-amber-400">
                            Belum ditugaskan
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="font-medium text-zinc-500 dark:text-zinc-500">
                          Kapasitas Ditawarkan:
                        </span>{" "}
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {trip.offered_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                          {trip.offered_volume_m3} m³
                        </span>
                      </div>
                      <div>
                        <span className="font-medium text-zinc-500 dark:text-zinc-500">
                          Rencana Berangkat:
                        </span>{" "}
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {formatTripDateTime(trip.planned_departure_at)}
                        </span>
                      </div>
                    </div>

                    {(trip.actual_departure_at || trip.actual_arrival_at) && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Aktual:{" "}
                        {trip.actual_departure_at
                          ? `Berangkat ${formatTripDateTime(
                              trip.actual_departure_at
                            )}`
                          : ""}
                        {trip.actual_arrival_at
                          ? ` · Tiba ${formatTripDateTime(
                              trip.actual_arrival_at
                            )}`
                          : ""}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    {trip.status === "draft" && (
                      <button
                        type="button"
                        onClick={() =>
                          setFormModalState({
                            open: true,
                            mode: "edit",
                            trip,
                          })
                        }
                        className="rounded-xl border border-zinc-300 px-3.5 py-2 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        Edit Draft
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailTrip(trip)}
                      className="rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                    >
                      Detail & Laporan
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Pagination */}
        {data.pagination.total_pages > 1 && (
          <div className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Halaman {data.pagination.page} dari {data.pagination.total_pages}{" "}
              ({data.pagination.total_items} perjalanan)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.pagination.page <= 1 || isRefreshing}
                onClick={() => handlePageChange(data.pagination.page - 1)}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={
                  data.pagination.page >= data.pagination.total_pages ||
                  isRefreshing
                }
                onClick={() => handlePageChange(data.pagination.page + 1)}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </section>

      {formModalState.open && (
        <TripFormModal
          mode={formModalState.mode}
          initialTrip={formModalState.trip}
          vehicles={vehicles}
          drivers={drivers}
          isCompanyVerified={isCompanyVerified}
          onClose={() =>
            setFormModalState({ open: false, mode: "create", trip: null })
          }
          onSuccess={() => {
            setFormModalState({ open: false, mode: "create", trip: null });
            refreshTrips(searchQuery, statusFilter, page);
          }}
        />
      )}

      {detailTrip && (
        <TripDetailModal
          tripId={detailTrip.id}
          initialTrip={detailTrip}
          isCompanyVerified={isCompanyVerified}
          onClose={() => setDetailTrip(null)}
          onEdit={(tripToEdit) => {
            setDetailTrip(null);
            setFormModalState({
              open: true,
              mode: "edit",
              trip: tripToEdit,
            });
          }}
          onTripChanged={() => {
            refreshTrips(searchQuery, statusFilter, page);
          }}
        />
      )}
    </main>
  );
}
