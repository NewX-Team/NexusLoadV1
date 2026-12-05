"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import {
  fetchVehicles,
  type VehicleOperationalStatus,
  type VehicleRecord,
  type VehiclesListData,
} from "@/lib/api/vehicles";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";
import { VehicleFormModal } from "@/components/VehicleFormModal";
import { VehicleDetailModal } from "@/components/VehicleDetailModal";

type FleetGateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; fleet: VehiclesListData };

export function FleetContent() {
  const router = useRouter();
  const [gateState, setGateState] = useState<FleetGateState>({
    status: "loading",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [formModalState, setFormModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    vehicle: VehicleRecord | null;
  }>({ open: false, mode: "create", vehicle: null });

  const [detailVehicle, setDetailVehicle] = useState<VehicleRecord | null>(
    null
  );

  const loadFleet = useCallback(
    async (search: string, status: string, signal?: AbortSignal) => {
      const vehiclesRes = await fetchVehicles({ search, status }, signal);
      if (signal?.aborted) return;

      if (!vehiclesRes.ok) {
        if (vehiclesRes.status === 401) {
          router.replace("/login");
          return;
        }
        if (vehiclesRes.code === "COMPANY_PROFILE_REQUIRED") {
          setGateState({ status: "needs_onboarding" });
          return;
        }
        setGateState({
          status: "error",
          message: vehiclesRes.message,
        });
        return;
      }

      setGateState({
        status: "ready",
        fleet: vehiclesRes.data,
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
            "Manajemen armada hanya tersedia untuk akun Company.",
        });
        return;
      }

      if (meRes.data.profile_status === "company_profile_incomplete") {
        setGateState({ status: "needs_onboarding" });
        return;
      }

      void loadFleet("", "", controller.signal);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadFleet, router]);

  async function handleFilterSubmit(
    nextSearch = searchQuery,
    nextStatus = statusFilter
  ) {
    setIsRefreshing(true);
    await loadFleet(nextSearch, nextStatus);
    setIsRefreshing(false);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    const res = await logoutUser();
    if (res.ok) {
      router.replace("/login");
      router.refresh();
      return;
    }
    setIsLoggingOut(false);
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-6 py-4 text-sm font-medium text-zinc-700 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          Memuat manajemen armada...
        </div>
      </div>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-200 bg-white p-6 shadow-sm dark:border-amber-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
            Profil Perusahaan Belum Dilengkapi
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Anda perlu melengkapi profil perusahaan terlebih dahulu sebelum
            mengelola inventaris armada kendaraan.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/onboarding/company"
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Lengkapi Profil Perusahaan
            </Link>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-6 shadow-sm dark:border-rose-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            Tidak Dapat Mengakses Armada
          </h1>
          <p className="text-sm text-rose-700 dark:text-rose-300">
            {gateState.message}
          </p>
          <Link
            href="/dashboard"
            className="inline-flex rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Kembali ke Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { company, summary, vehicles } = gateState.fleet;

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-zinc-950 dark:text-zinc-50"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
                NL
              </span>
              <span>Nexus Load</span>
            </Link>
            <span className="text-xs text-zinc-400 dark:text-zinc-600">/</span>
            <Link
              href="/dashboard"
              className="text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Dashboard
            </Link>
            <span className="text-xs text-zinc-400 dark:text-zinc-600">/</span>
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Fleet Management
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="cursor-pointer rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {isLoggingOut ? "Keluar..." : "Logout"}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-6 py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {company.name}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Manajemen Armada Kendaraan
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Kelola inventaris armada perusahaan, kapasitas muatan, serta status
              operasional kendaraan.
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", vehicle: null })
            }
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700"
          >
            + Tambah Kendaraan
          </button>
        </div>

        {company.verification_status !== "verified" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
            <span className="font-semibold">
              Status Perusahaan: {company.verification_status}.
            </span>{" "}
            Anda dapat mengelola inventaris kendaraan internal, namun armada belum
            boleh ditawarkan melalui perjalanan sebelum perusahaan terverifikasi.
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Total Kendaraan
            </p>
            <p className="mt-2 text-3xl font-bold text-zinc-950 dark:text-zinc-50">
              {summary.total}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200/80 bg-white p-5 shadow-sm dark:border-emerald-900/60 dark:bg-zinc-900">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Kendaraan Aktif
            </p>
            <p className="mt-2 text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.active}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-sm dark:border-amber-900/60 dark:bg-zinc-900">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Dalam Perawatan
            </p>
            <p className="mt-2 text-3xl font-bold text-amber-600 dark:text-amber-400">
              {summary.in_maintenance}
            </p>
          </div>
        </div>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleFilterSubmit();
            }}
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari berdasarkan nomor polisi (misal: B 1234)..."
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />

            <select
              value={statusFilter}
              onChange={(e) => {
                const next = e.target.value as VehicleOperationalStatus | "";
                setStatusFilter(next);
                void handleFilterSubmit(searchQuery, next);
              }}
              className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="in_maintenance">Dalam Perawatan</option>
              <option value="inactive">Nonaktif</option>
              <option value="retired">Pensiun (Retired)</option>
            </select>

            <button
              type="submit"
              disabled={isRefreshing}
              className="cursor-pointer rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {isRefreshing ? "Mencari..." : "Cari"}
            </button>
          </form>

          {vehicles.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-200 p-10 text-center dark:border-zinc-800">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {searchQuery || statusFilter
                  ? "Tidak ada kendaraan yang sesuai dengan filter pencarian."
                  : "Belum ada kendaraan terdaftar di armada perusahaan Anda."}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Klik tombol &ldquo;+ Tambah Kendaraan&rdquo; untuk mendaftarkan
                kendaraan pertama Anda.
              </p>
            </div>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                    <th className="py-3 pr-4">Nomor Polisi</th>
                    <th className="py-3 pr-4">Tipe</th>
                    <th className="py-3 pr-4">Kapasitas</th>
                    <th className="py-3 pr-4">Jenis Barang</th>
                    <th className="py-3 pr-4">Status Operasional</th>
                    <th className="py-3 pr-4">Status Inspeksi</th>
                    <th className="py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {vehicles.map((vehicle) => (
                    <tr
                      key={vehicle.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-950/40"
                    >
                      <td className="py-3.5 pr-4 font-mono font-semibold text-zinc-950 dark:text-zinc-50">
                        {vehicle.plate_number}
                      </td>
                      <td className="py-3.5 pr-4 text-zinc-700 dark:text-zinc-300">
                        {vehicle.vehicle_type}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                        {vehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
                        {vehicle.max_volume_m3.toLocaleString("id-ID")} m³
                      </td>
                      <td className="py-3.5 pr-4">
                        <div className="flex max-w-[220px] flex-wrap gap-1">
                          {vehicle.allowed_cargo_types.length > 0 ? (
                            vehicle.allowed_cargo_types.map((cargo) => (
                              <span
                                key={cargo}
                                className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                              >
                                {cargo}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-zinc-400">-</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4">
                        <OperationalStatusBadge status={vehicle.status} />
                      </td>
                      <td className="py-3.5 pr-4">
                        <InspectionStatusBadge
                          status={vehicle.inspection_status}
                        />
                      </td>
                      <td className="py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailVehicle(vehicle)}
                            className="cursor-pointer rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            Detail
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFormModalState({
                                open: true,
                                mode: "edit",
                                vehicle,
                              })
                            }
                            className="cursor-pointer rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {formModalState.open && (
        <VehicleFormModal
          mode={formModalState.mode}
          initialVehicle={formModalState.vehicle}
          onClose={() =>
            setFormModalState({ open: false, mode: "create", vehicle: null })
          }
          onSuccess={() => {
            setFormModalState({ open: false, mode: "create", vehicle: null });
            void handleFilterSubmit();
          }}
        />
      )}

      {detailVehicle && (
        <VehicleDetailModal
          vehicleId={detailVehicle.id}
          initialVehicle={detailVehicle}
          onClose={() => setDetailVehicle(null)}
          onEdit={(vehicle) => {
            setDetailVehicle(null);
            setFormModalState({ open: true, mode: "edit", vehicle });
          }}
          onStatusUpdated={() => {
            void handleFilterSubmit();
          }}
        />
      )}
    </div>
  );
}
