"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Search, Truck } from "lucide-react";
import { fetchCurrentUser } from "@/lib/api/auth";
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

const FLEET_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Status" },
  { value: "active", label: "Aktif" },
  { value: "in_maintenance", label: "Dalam Perawatan" },
  { value: "inactive", label: "Nonaktif" },
  { value: "retired", label: "Pensiun (Retired)" },
];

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
          message: "Manajemen armada hanya tersedia untuk akun Company.",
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

  if (gateState.status === "loading") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat manajemen armada...
        </div>
      </div>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="warning"
          title="Profil Perusahaan Belum Dilengkapi"
          description="Anda perlu melengkapi profil perusahaan terlebih dahulu sebelum mengelola inventaris armada kendaraan."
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
          title="Tidak Dapat Mengakses Armada"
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

  const { company, summary, vehicles } = gateState.fleet;

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow={company.name}
        title="Manajemen Armada Kendaraan"
        description="Kelola inventaris armada perusahaan, kapasitas muatan, kategori barang yang diizinkan, serta status operasional kendaraan."
        actions={
          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", vehicle: null })
            }
            className={consoleAccentBtnClass}
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Tambah Kendaraan
          </button>
        }
      />

      {company.verification_status !== "verified" && (
        <ConsoleAlert tone="warning" title={`Status Perusahaan: ${company.verification_status}`}>
          Anda dapat mengelola inventaris kendaraan internal, namun armada belum
          boleh ditawarkan melalui perjalanan sebelum perusahaan terverifikasi.
        </ConsoleAlert>
      )}

      <ConsoleMetricStrip
        items={[
          {
            label: "Total Kendaraan",
            value: summary.total,
            note: "Seluruh unit terdaftar",
          },
          {
            label: "Kendaraan Aktif",
            value: summary.active,
            note: "Siap operasional",
            accent: "navy",
          },
          {
            label: "Dalam Perawatan",
            value: summary.in_maintenance,
            note: "Maintenance / bengkel",
            accent: summary.in_maintenance > 0 ? "terracotta" : "default",
          },
        ]}
      />

      <section className={`${consolePanelClass} p-5`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFilterSubmit();
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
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
              placeholder="Cari berdasarkan nomor polisi (misal: B 1234)..."
              aria-label="Cari nomor polisi kendaraan"
              className={`${consoleInputClass} pl-9`}
            />
          </div>

          <AppSelect
            ariaLabel="Filter status operasional kendaraan"
            value={statusFilter}
            onChange={(val) => {
              const next = val as VehicleOperationalStatus | "";
              setStatusFilter(next);
              void handleFilterSubmit(searchQuery, next);
            }}
            options={FLEET_STATUS_OPTIONS}
            placeholder="Semua Status"
            className="sm:w-52"
            minMenuWidth={210}
          />

          <button
            type="submit"
            disabled={isRefreshing}
            className={consolePrimaryBtnClass}
          >
            {isRefreshing ? "Mencari..." : "Cari"}
          </button>
        </form>

        {vehicles.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 px-6 py-10 text-center">
            <Truck
              className="h-7 w-7 text-[#18324B]/45"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-[#18324B]">
              {searchQuery || statusFilter
                ? "Tidak ada kendaraan yang sesuai dengan filter pencarian."
                : "Belum ada kendaraan terdaftar di armada perusahaan Anda."}
            </p>
            <p className="mt-1 text-xs text-[#18324B]/65">
              Klik tombol &ldquo;Tambah Kendaraan&rdquo; untuk mendaftarkan
              kendaraan pertama Anda.
            </p>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#18324B]/16 bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                  <th className="px-3 py-2.5">Nomor Polisi</th>
                  <th className="px-3 py-2.5">Tipe</th>
                  <th className="px-3 py-2.5">Kapasitas</th>
                  <th className="px-3 py-2.5">Jenis Barang</th>
                  <th className="px-3 py-2.5">Status Operasional</th>
                  <th className="px-3 py-2.5">Status Inspeksi</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18324B]/12">
                {vehicles.map((vehicle) => (
                  <tr
                    key={vehicle.id}
                    className="transition-colors hover:bg-[#ECE7DA]/45"
                  >
                    <td className="px-3 py-3 font-mono text-sm font-semibold text-[#18324B]">
                      {vehicle.plate_number}
                    </td>
                    <td className="px-3 py-3 text-[#18324B]/85">
                      {vehicle.vehicle_type}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-[#18324B]/85">
                      {vehicle.max_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                      {vehicle.max_volume_m3.toLocaleString("id-ID")} m³
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex max-w-[230px] flex-wrap gap-1">
                        {vehicle.allowed_cargo_types.length > 0 ? (
                          vehicle.allowed_cargo_types.map((cargo) => (
                            <span
                              key={cargo}
                              className="rounded-[4px] border border-[#18324B]/16 bg-[#ECE7DA]/75 px-2 py-0.5 text-[11px] font-medium text-[#18324B]"
                            >
                              {cargo}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-[#18324B]/45">-</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <OperationalStatusBadge status={vehicle.status} />
                    </td>
                    <td className="px-3 py-3">
                      <InspectionStatusBadge
                        status={vehicle.inspection_status}
                      />
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailVehicle(vehicle)}
                          className="min-h-11 cursor-pointer rounded-[6px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-1.5 text-xs font-semibold text-[#18324B] transition-colors hover:bg-[#ECE7DA] sm:min-h-0"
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
                          className="min-h-11 cursor-pointer rounded-[6px] border border-[#C8754D]/45 bg-[#C8754D]/12 px-3 py-1.5 text-xs font-semibold text-[#8C3F19] transition-colors hover:bg-[#C8754D]/22 sm:min-h-0"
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
