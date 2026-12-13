"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Route, Search } from "lucide-react";
import { fetchCurrentUser } from "@/lib/api/auth";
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
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsoleMetricStrip,
  ConsolePageHeader,
  consoleAccentBtnClass,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const TRIP_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Status" },
  { value: "draft", label: "Draft" },
  { value: "scheduled", label: "Terjadwal" },
  { value: "in_transit", label: "Dalam Perjalanan" },
  { value: "completed", label: "Selesai" },
  { value: "cancelled", label: "Dibatalkan" },
];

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

      void loadTripsWorkspace("", "", 1, controller.signal);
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

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    void refreshTrips(searchQuery, statusFilter, 1);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    setPage(1);
    void refreshTrips(searchQuery, nextStatus, 1);
  }

  function handleResetFilters() {
    setSearchQuery("");
    setStatusFilter("");
    setPage(1);
    void refreshTrips("", "", 1);
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    void refreshTrips(searchQuery, statusFilter, nextPage);
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat manajemen perjalanan...
        </div>
      </div>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="warning"
          title="Profil Perusahaan Belum Lengkap"
          description="Lengkapi profil perusahaan Anda terlebih dahulu sebelum membuat dan mengelola perjalanan armada."
          actions={
            <>
              <Link href="/onboarding/company" className={consoleAccentBtnClass}>
                Lengkapi Profil Perusahaan
              </Link>
              <Link href="/dashboard" className={consoleSecondaryBtnClass}>
                Kembali ke Dashboard
              </Link>
            </>
          }
        />
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="error"
          title={
            gateState.status === "forbidden"
              ? "Akses Ditolak"
              : "Gagal Memuat Data Perjalanan"
          }
          description={gateState.message}
          actions={
            <Link href="/dashboard" className={consolePrimaryBtnClass}>
              Kembali ke Dashboard
            </Link>
          }
        />
      </div>
    );
  }

  const { data, vehicles, drivers } = gateState;
  const isCompanyVerified = data.company.verification_status === "verified";

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow={data.company.name}
        title="Manajemen Perjalanan & Jadwal Rute"
        description="Rencanakan jadwal rute, cek bentrokan jadwal kendaraan dan driver, publikasikan trip, serta pantau laporan lapangan dari pengemudi."
        actions={
          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", trip: null })
            }
            className={consoleAccentBtnClass}
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Buat Perjalanan (Draft)
          </button>
        }
      />

      {!isCompanyVerified && (
        <ConsoleAlert
          tone="warning"
          title={`Status verifikasi perusahaan: ${data.company.verification_status}`}
        >
          Anda dapat menyusun perjalanan berstatus <strong>Draft</strong>{" "}
          terlebih dahulu, namun publikasi perjalanan ke status{" "}
          <strong>Terjadwal</strong> dan pengelolaan daftar pengemudi baru aktif
          setelah akun perusahaan diverifikasi oleh Super Admin.
        </ConsoleAlert>
      )}

      <ConsoleMetricStrip
        items={[
          { label: "Total Perjalanan", value: data.summary.total },
          { label: "Draft", value: data.summary.draft },
          { label: "Terjadwal", value: data.summary.scheduled, accent: "navy" },
          {
            label: "Dalam Perjalanan",
            value: data.summary.in_transit,
            accent: data.summary.in_transit > 0 ? "terracotta" : "default",
          },
          { label: "Selesai", value: data.summary.completed, accent: "navy" },
        ]}
      />

      <section className={`${consolePanelClass} p-5`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#18324B]/45"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari rute asal atau tujuan (mis. Jakarta, Surabaya)..."
                aria-label="Cari rute perjalanan"
                className={`${consoleInputClass} pl-9`}
              />
            </div>
            <button
              type="submit"
              disabled={isRefreshing}
              className={consolePrimaryBtnClass}
            >
              {isRefreshing ? "Mencari..." : "Cari Rute"}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              value={statusFilter}
              onChange={(val) => handleStatusFilterChange(val)}
              ariaLabel="Filter status perjalanan"
              options={TRIP_STATUS_OPTIONS}
              placeholder="Semua Status"
              className="sm:w-48"
              minMenuWidth={210}
            />

            {(searchQuery || statusFilter) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className={consoleSecondaryBtnClass}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#18324B]/68">
          Catatan kapasitas & jadwal: kapasitas yang ditawarkan pada setiap trip
          tidak dapat melebihi kapasitas maksimum kendaraan pada Fleet
          Management, dan setiap jadwal aktif diperiksa terhadap bentrokan waktu
          kendaraan maupun pengemudi.
        </p>

        {data.trips.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 px-6 py-10 text-center">
            <Route
              className="h-7 w-7 text-[#18324B]/45"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-[#18324B]">
              {searchQuery || statusFilter
                ? "Tidak ada perjalanan yang cocok dengan filter Anda."
                : "Belum ada perjalanan yang dibuat."}
            </p>
            <p className="mt-1 text-xs text-[#18324B]/65">
              Buat perjalanan baru dalam status Draft dengan memilih armada dari
              Fleet Management.
            </p>
            <div className="mt-4">
              <button
                type="button"
                onClick={() =>
                  setFormModalState({ open: true, mode: "create", trip: null })
                }
                className={consoleAccentBtnClass}
              >
                Buat Perjalanan Pertama
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#18324B]/16 bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                  <th className="px-3 py-2.5">Rute & Waktu</th>
                  <th className="px-3 py-2.5">Armada & Inspeksi</th>
                  <th className="px-3 py-2.5">Pengemudi</th>
                  <th className="px-3 py-2.5">Kapasitas Ditawarkan</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18324B]/12">
                {data.trips.map((trip) => (
                  <tr
                    key={trip.id}
                    className="align-top transition-colors hover:bg-[#ECE7DA]/45"
                  >
                    <td className="px-3 py-3.5">
                      <p className="font-semibold text-[#18324B]">
                        {trip.origin_location} → {trip.destination_location}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-[#18324B]/68">
                        Rencana: {formatTripDateTime(trip.planned_departure_at)}
                      </p>
                      {(trip.actual_departure_at || trip.actual_arrival_at) && (
                        <p className="mt-0.5 text-xs font-medium text-[#18324B]">
                          Aktual:{" "}
                          {trip.actual_departure_at
                            ? `Berangkat ${formatTripDateTime(trip.actual_departure_at)}`
                            : ""}
                          {trip.actual_arrival_at
                            ? ` · Tiba ${formatTripDateTime(trip.actual_arrival_at)}`
                            : ""}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-xs">
                      {trip.vehicle ? (
                        <div className="space-y-1">
                          <p className="font-mono font-semibold text-[#18324B]">
                            {trip.vehicle.plate_number}{" "}
                            <span className="font-sans font-normal text-[#18324B]/72">
                              ({trip.vehicle.vehicle_type})
                            </span>
                          </p>
                          <InspectionStatusBadge
                            status={trip.vehicle.inspection_status}
                          />
                        </div>
                      ) : (
                        <span className="text-[#18324B]/50">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-xs">
                      {trip.driver ? (
                        <span className="font-semibold text-[#18324B]">
                          {trip.driver.full_name}
                        </span>
                      ) : (
                        <span className="font-medium text-[#9A4B28]">
                          Belum ditugaskan
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 font-mono text-xs text-[#18324B]/85">
                      {trip.offered_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                      {trip.offered_volume_m3} m³
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <TripStatusBadge status={trip.status} />
                        {typeof trip.reports_count === "number" &&
                          trip.reports_count > 0 && (
                            <span className="inline-flex rounded-[4px] border border-[#18324B]/22 bg-[#ECE7DA] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#18324B]">
                              {trip.reports_count} Laporan
                            </span>
                          )}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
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
                            className="min-h-11 cursor-pointer rounded-[6px] border border-[#C8754D]/45 bg-[#C8754D]/12 px-3 py-1.5 text-xs font-semibold text-[#8C3F19] transition-colors hover:bg-[#C8754D]/22 sm:min-h-0"
                          >
                            Edit Draft
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailTrip(trip)}
                          className="min-h-11 cursor-pointer rounded-[6px] bg-[#18324B] px-3 py-1.5 text-xs font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] sm:min-h-0"
                        >
                          Detail & Laporan
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data.pagination.total_pages > 1 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#18324B]/14 pt-4 text-sm">
            <span className="font-mono text-xs text-[#18324B]/68">
              Halaman {data.pagination.page} dari {data.pagination.total_pages}{" "}
              ({data.pagination.total_items} perjalanan)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.pagination.page <= 1 || isRefreshing}
                onClick={() => handlePageChange(data.pagination.page - 1)}
                className={consoleSecondaryBtnClass}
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
                className={consoleSecondaryBtnClass}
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
            void refreshTrips(searchQuery, statusFilter, page);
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
            void refreshTrips(searchQuery, statusFilter, page);
          }}
        />
      )}
    </div>
  );
}
